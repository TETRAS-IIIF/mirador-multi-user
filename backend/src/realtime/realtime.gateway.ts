import {
  ForbiddenException,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Repository } from 'typeorm';
import { API_TOKEN_PREFIX } from '../api-token/api-token.constants';
import { GroupProjectRights } from '../enum/rights';
import { ProjectAccessService } from '../project-access/project-access.service';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { TokenVersionService } from '../token-version/token-version.service';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import {
  assertProjectRight,
  getProjectRight,
  READ_RIGHTS,
  WRITE_RIGHTS,
} from '../utils/project-rights';
import { corsOptions, corsOrigins } from '../config/http-security';
import {
  AnnotationEvent,
  RealtimeEventVisibility,
} from './entities/annotation-event.entity';
import {
  eventChannel,
  RealtimeEventSink,
  serveEvent,
} from './realtime.contract';

/** Re-validation of a connection: default every 5 minutes, `0` turns it off. */
export const DEFAULT_REVALIDATION_SECONDS = 300;

/**
 * `REALTIME_REVALIDATION_SECONDS`, in milliseconds. Unset, empty or invalid:
 * the default. `0`: no periodic re-validation (handshake and subscribe checks
 * still apply).
 */
export function revalidationIntervalMs(
  raw: string | undefined = process.env.REALTIME_REVALIDATION_SECONDS,
): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_REVALIDATION_SECONDS * 1000;
  }
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return DEFAULT_REVALIDATION_SECONDS * 1000;
  }
  return seconds * 1000;
}

interface ConnectedUser {
  id: number;
  name: string | null;
  /** The token as presented at handshake, re-verified at each re-validation. */
  token: string;
}

interface RoomMember {
  socket: Socket;
  right: GroupProjectRights;
}

const roomName = (projectId: number) => `project:${projectId}`;

/**
 * Origin policy of the socket handshake: the same origins the REST API
 * allows (FRONTEND_URL + API_CORS_ORIGINS). Requests without an Origin
 * header are not browser calls and are let through, as on the REST side.
 */
const allowedOrigins = corsOrigins();
const originAllowed = (origin: string | undefined): boolean => {
  if (!origin) return true;
  if (allowedOrigins === '*') return true;
  return allowedOrigins.includes(origin.replace(/\/+$/, ''));
};

/**
 * Socket.io gateway serving the realtime annotation events on the same port
 * as the REST API (docs/realtime-events.md).
 *
 * - Handshake auth verifies the JWT exactly like the AuthGuard (signature,
 *   expiry, confirmed email, revocation, subscription); personal access
 *   tokens are not accepted here. No valid token: the connection is refused.
 * - `subscribe { projectId }` checks the read rights and joins the room
 *   `project:<id>`; the connection's right on each project is remembered and
 *   re-checked on every subscribe and at each re-validation tick.
 * - Re-validation (REALTIME_REVALIDATION_SECONDS) re-verifies the token and
 *   the rights of every joined room: a revoked or expired token disconnects,
 *   a lost right drops the room.
 * - Emission filters per connection: draft and batch events go only to
 *   connections holding write rights on the project.
 *
 * The room registry is in memory: fine while the backend runs as a single
 * process (the event log in MariaDB keeps catch-up working across replicas).
 */
@WebSocketGateway({
  cors: corsOptions(),
  allowRequest: (req, callback) =>
    callback(null, originAllowed(req.headers.origin)),
})
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy,
    RealtimeEventSink
{
  private readonly logger = new CustomLogger();
  /** projectId -> socketId -> member, the per-connection rights registry. */
  private readonly rooms = new Map<number, Map<string, RoomMember>>();
  /**
   * Projects each connection asked for. The rights lookup of a subscribe takes
   * time: the client may unsubscribe or disconnect before it answers, and must
   * not be registered then.
   */
  private readonly wanted = new WeakMap<Socket, Set<number>>();
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly links: ProjectAccessService,
    private readonly tokenVersions: TokenVersionService,
    private readonly subscriptionCheck: SubscriptionCheckService,
    @InjectRepository(AnnotationEvent)
    private readonly events: Repository<AnnotationEvent>,
  ) {}

  afterInit(server: Server) {
    server.use((socket, next) => {
      this.authenticate(socket)
        .then((user) => {
          socket.data.user = user;
          next();
        })
        .catch(() => next(new Error('unauthorized')));
    });
  }

  handleConnection(client: Socket) {
    client.data.projectIds = new Set<number>();
    const ms = revalidationIntervalMs();
    if (ms <= 0) return;
    const timer = setInterval(() => void this.revalidate(client), ms);
    timer.unref?.();
    this.timers.set(client.id, timer);
  }

  handleDisconnect(client: Socket) {
    const timer = this.timers.get(client.id);
    if (timer) clearInterval(timer);
    this.timers.delete(client.id);
    this.wanted.delete(client);
    for (const projectId of client.data.projectIds ?? []) {
      this.rooms.get(projectId)?.delete(client.id);
    }
    client.data.projectIds = new Set<number>();
  }

  onModuleDestroy() {
    for (const timer of this.timers.values()) clearInterval(timer);
    this.timers.clear();
  }

  /**
   * Verifies the handshake token like the AuthGuard does for REST requests.
   * Throws when the connection must be refused.
   */
  private async authenticate(socket: Socket): Promise<ConnectedUser> {
    const token = this.extractToken(socket);
    // Personal access tokens are for the REST API, not for sockets.
    if (!token || token.startsWith(API_TOKEN_PREFIX)) {
      throw new Error('unauthorized');
    }
    const payload = await this.jwtService.verifyAsync(token, {
      secret: process.env.JWT_SECRET,
    });
    if (!payload.isEmailConfirmed) {
      throw new Error('email not confirmed');
    }
    // Revoked token, deleted or unconfirmed user.
    await this.tokenVersions.checkToken(payload);
    await this.subscriptionCheck.checkToken(payload);
    const id = Number(payload.sub);
    if (!Number.isInteger(id)) {
      throw new Error('unauthorized');
    }
    return {
      id,
      name: typeof payload.user === 'string' ? payload.user : null,
      token,
    };
  }

  private extractToken(socket: Socket): string | undefined {
    const fromAuth = socket.handshake.auth?.token;
    if (typeof fromAuth === 'string' && fromAuth) return fromAuth;
    const header = socket.handshake.headers?.authorization;
    if (typeof header === 'string') {
      const [type, value] = header.split(' ');
      if (type === 'Bearer' && value) return value;
    }
    return undefined;
  }

  /**
   * `subscribe { projectId }`: join the project room. The rights are
   * re-checked on every subscribe; the answer acknowledges the join or
   * refuses it (no join).
   */
  @SubscribeMessage('subscribe')
  async onSubscribe(client: Socket, data: any) {
    const user = client.data.user as ConnectedUser;
    const projectId = Number(data?.projectId);
    if (!Number.isInteger(projectId)) {
      return { ok: false, error: 'a valid projectId is required' };
    }
    const wanted = this.wanted.get(client) ?? new Set<number>();
    wanted.add(projectId);
    this.wanted.set(client, wanted);
    let right: GroupProjectRights;
    try {
      right = await assertProjectRight(
        this.links,
        user.id,
        projectId,
        READ_RIGHTS,
      );
    } catch (error) {
      if (!(error instanceof ForbiddenException)) {
        return { ok: false, error: 'unavailable' };
      }
      this.dropProject(client, projectId);
      return { ok: false, error: 'forbidden' };
    }
    if (!this.wanted.get(client)?.has(projectId)) {
      return { ok: false, error: 'cancelled' };
    }
    client.join(roomName(projectId));
    this.setMember(client, projectId, right);
    // Read after joining, so no event falls between this id and the socket.
    const lastEventId = await this.lastEventId(projectId, right);
    return { ok: true, projectId, right, lastEventId };
  }

  /** `unsubscribe { projectId }`: leave the project room. */
  @SubscribeMessage('unsubscribe')
  onUnsubscribe(client: Socket, data: any) {
    const projectId = Number(data?.projectId);
    if (Number.isInteger(projectId)) {
      this.wanted.get(client)?.delete(projectId);
      this.dropProject(client, projectId);
    }
    return { ok: true };
  }

  /**
   * Id of the latest event this right may see (0: none), where the client's
   * later catch-up starts. Null when it can't be read: the subscription stands.
   */
  private async lastEventId(
    projectId: number,
    right: GroupProjectRights,
  ): Promise<number | null> {
    try {
      const last = await this.events.findOne({
        select: { id: true },
        where: {
          projectId,
          ...(WRITE_RIGHTS.includes(right)
            ? {}
            : { visibility: RealtimeEventVisibility.ALL }),
        },
        order: { id: 'DESC' },
      });
      return last?.id ?? 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn('Realtime: last event lookup failed: ' + message);
      return null;
    }
  }

  /**
   * Periodic re-validation of one connection: the token (expiry, revocation,
   * subscription) and the rights on every joined room. Token failure
   * disconnects; a lost right drops the room; a check that is temporarily
   * unavailable changes nothing and is retried at the next tick.
   */
  private async revalidate(client: Socket) {
    const user = client.data.user as ConnectedUser | undefined;
    if (!user) return;
    try {
      const payload = await this.jwtService.verifyAsync(user.token, {
        secret: process.env.JWT_SECRET,
      });
      await this.tokenVersions.checkToken(payload);
      await this.subscriptionCheck.checkToken(payload);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        this.logger.warn(
          'Realtime: token check unavailable for user ' +
            user.id +
            ', keeping the connection until the next tick',
        );
        return;
      }
      this.logger.warn(
        'Realtime: token no longer valid, disconnecting user ' + user.id,
      );
      client.disconnect(true);
      return;
    }
    for (const projectId of [...(client.data.projectIds ?? [])]) {
      let right: GroupProjectRights | null;
      try {
        right = await getProjectRight(this.links, user.id, projectId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          'Realtime: rights lookup failed for user ' +
            user.id +
            ' on project ' +
            projectId +
            ' (' +
            message +
            '), keeping the room until the next tick',
        );
        continue;
      }
      // Unsubscribed or disconnected during the lookup.
      if (!client.data.projectIds?.has(projectId)) continue;
      if (!right || !READ_RIGHTS.includes(right)) {
        this.logger.warn(
          'Realtime: user ' +
            user.id +
            ' lost read rights on project ' +
            projectId,
        );
        this.dropProject(client, projectId);
      } else {
        this.setMember(client, projectId, right);
      }
    }
  }

  private setMember(
    client: Socket,
    projectId: number,
    right: GroupProjectRights,
  ) {
    let members = this.rooms.get(projectId);
    if (!members) {
      members = new Map<string, RoomMember>();
      this.rooms.set(projectId, members);
    }
    members.set(client.id, { socket: client, right });
    (client.data.projectIds as Set<number>).add(projectId);
  }

  private dropProject(client: Socket, projectId: number) {
    client.leave(roomName(projectId));
    this.rooms.get(projectId)?.delete(client.id);
    (client.data.projectIds as Set<number>)?.delete(projectId);
  }

  /**
   * Sends one logged event to the connections of its project room, filtered
   * per connection: writers-only events skip the readers.
   */
  broadcastEvent(row: AnnotationEvent) {
    const members = this.rooms.get(row.projectId);
    if (!members || members.size === 0) return;
    const channel = eventChannel(row.kind);
    const payload = serveEvent(row);
    for (const member of members.values()) {
      if (
        row.visibility === RealtimeEventVisibility.WRITERS &&
        !WRITE_RIGHTS.includes(member.right)
      ) {
        continue;
      }
      member.socket.emit(channel, payload);
    }
  }
}
