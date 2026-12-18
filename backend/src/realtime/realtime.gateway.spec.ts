import { ServiceUnavailableException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { Socket } from 'socket.io';
import { GroupProjectRights } from '../enum/rights';
import { ProjectAccessService } from '../project-access/project-access.service';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { TokenVersionService } from '../token-version/token-version.service';
import {
  AnnotationEvent,
  RealtimeEventKind,
  RealtimeEventVisibility,
} from './entities/annotation-event.entity';
import {
  ANNOTATION_EVENT_CHANNEL,
  BATCH_EVENT_CHANNEL,
} from './realtime.contract';
import {
  DEFAULT_REVALIDATION_SECONDS,
  RealtimeGateway,
  revalidationIntervalMs,
} from './realtime.gateway';

describe('revalidationIntervalMs', () => {
  const OLD = process.env.REALTIME_REVALIDATION_SECONDS;
  afterEach(() => {
    if (OLD === undefined) delete process.env.REALTIME_REVALIDATION_SECONDS;
    else process.env.REALTIME_REVALIDATION_SECONDS = OLD;
  });

  it('defaults to 5 minutes when unset, empty or invalid', () => {
    expect(revalidationIntervalMs(undefined)).toBe(
      DEFAULT_REVALIDATION_SECONDS * 1000,
    );
    expect(revalidationIntervalMs('')).toBe(
      DEFAULT_REVALIDATION_SECONDS * 1000,
    );
    expect(revalidationIntervalMs('abc')).toBe(
      DEFAULT_REVALIDATION_SECONDS * 1000,
    );
    expect(revalidationIntervalMs('-1')).toBe(
      DEFAULT_REVALIDATION_SECONDS * 1000,
    );
  });

  it('reads the configured seconds, and 0 turns the re-validation off', () => {
    expect(revalidationIntervalMs('5')).toBe(5000);
    expect(revalidationIntervalMs('0')).toBe(0);
    expect(revalidationIntervalMs('600')).toBe(600000);
  });
});

describe('RealtimeGateway', () => {
  const USER = { id: 10, name: 'alice', token: 'token-alice' };
  /** userId -> projectId -> right, reset before each test. */
  let rights: Record<number, Record<number, GroupProjectRights>>;

  const links = {
    getHighestRightForProject: async (userId: number, projectId: number) =>
      rights[userId]?.[projectId]
        ? { rights: rights[userId][projectId] }
        : null,
  } as unknown as ProjectAccessService;

  let jwt: { verifyAsync: jest.Mock };
  let tokenVersions: { checkToken: jest.Mock };
  let subscription: { checkToken: jest.Mock };
  let events: { findOne: jest.Mock };
  let gateway: RealtimeGateway;

  const client = (id: string, user = USER) =>
    ({
      id,
      data: { user, projectIds: new Set<number>() },
      join: jest.fn(),
      leave: jest.fn(),
      emit: jest.fn(),
      disconnect: jest.fn(),
    }) as unknown as Socket;

  const event = (over: Partial<AnnotationEvent> = {}) =>
    ({
      id: 1,
      projectId: 42,
      kind: RealtimeEventKind.ANNOTATION,
      visibility: RealtimeEventVisibility.ALL,
      action: 'created',
      payload: { v: 1, action: 'created' },
      createdAt: new Date('2026-01-02T03:04:05Z'),
      ...over,
    }) as AnnotationEvent;

  beforeEach(() => {
    rights = {
      10: { 42: GroupProjectRights.EDITOR, 43: GroupProjectRights.READER },
      11: { 42: GroupProjectRights.READER },
    };
    jwt = { verifyAsync: jest.fn(async () => ({ sub: 10 })) };
    tokenVersions = { checkToken: jest.fn(async () => undefined) };
    subscription = { checkToken: jest.fn(async () => undefined) };
    events = { findOne: jest.fn(async () => ({ id: 12 })) };
    gateway = new RealtimeGateway(
      jwt as unknown as JwtService,
      links,
      tokenVersions as unknown as TokenVersionService,
      subscription as unknown as SubscriptionCheckService,
      events as unknown as Repository<AnnotationEvent>,
    );
  });

  describe('subscribe', () => {
    it('joins the room and answers the right when the user may read', async () => {
      const socket = client('s1');
      const answer = await gateway.onSubscribe(socket, { projectId: 42 });
      expect(answer).toEqual({
        ok: true,
        projectId: 42,
        right: GroupProjectRights.EDITOR,
        lastEventId: 12,
      });
      expect(socket.join).toHaveBeenCalledWith('project:42');
    });

    it('refuses without joining when the user cannot read the project', async () => {
      const socket = client('s1', { id: 99, name: 'mallory', token: 't' });
      const answer = await gateway.onSubscribe(socket, { projectId: 42 });
      expect(answer).toEqual({ ok: false, error: 'forbidden' });
      expect(socket.join).not.toHaveBeenCalled();
    });

    it('reads the last event a reader may see, and survives a failure', async () => {
      const reader = client('s2', { id: 11, name: 'bob', token: 't' });
      events.findOne.mockResolvedValueOnce(null);
      expect(
        await gateway.onSubscribe(reader, { projectId: 42 }),
      ).toMatchObject({ ok: true, lastEventId: 0 });
      expect(events.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { projectId: 42, visibility: RealtimeEventVisibility.ALL },
        }),
      );
      events.findOne.mockRejectedValueOnce(new Error('db gone'));
      expect(
        await gateway.onSubscribe(reader, { projectId: 42 }),
      ).toMatchObject({ ok: true, lastEventId: null });
    });

    it.each(['disconnect', 'unsubscribe'])(
      'does not register a client gone during the rights lookup (%s)',
      async (how) => {
        const socket = client('s1');
        const answer = gateway.onSubscribe(socket, { projectId: 42 });
        if (how === 'disconnect') gateway.handleDisconnect(socket);
        else gateway.onUnsubscribe(socket, { projectId: 42 });
        expect(await answer).toEqual({ ok: false, error: 'cancelled' });
        expect(socket.join).not.toHaveBeenCalled();
        gateway.broadcastEvent(event());
        expect(socket.emit).not.toHaveBeenCalled();
      },
    );

    it('drops the room when a new subscribe is refused', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      delete rights[10][42];
      expect(await gateway.onSubscribe(socket, { projectId: 42 })).toEqual({
        ok: false,
        error: 'forbidden',
      });
      gateway.broadcastEvent(event());
      expect(socket.emit).not.toHaveBeenCalled();
    });

    it('refuses an invalid projectId', async () => {
      const socket = client('s1');
      expect(await gateway.onSubscribe(socket, { projectId: 'abc' })).toEqual({
        ok: false,
        error: 'a valid projectId is required',
      });
      expect(socket.join).not.toHaveBeenCalled();
    });

    it('re-checks the rights on each subscribe', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      rights[10][42] = GroupProjectRights.READER;
      const answer = await gateway.onSubscribe(socket, { projectId: 42 });
      expect(answer).toMatchObject({
        ok: true,
        right: GroupProjectRights.READER,
      });
    });
  });

  describe('broadcastEvent', () => {
    const subscribe = async (socket: Socket, projectId = 42) =>
      gateway.onSubscribe(socket, { projectId });

    it('sends all-events to readers and writers alike', async () => {
      const editor = client('s1');
      const reader = client('s2', { id: 11, name: 'bob', token: 't' });
      await subscribe(editor);
      await subscribe(reader);

      gateway.broadcastEvent(event());

      expect(editor.emit).toHaveBeenCalledWith(
        ANNOTATION_EVENT_CHANNEL,
        expect.objectContaining({ id: 1, v: 1, action: 'created' }),
      );
      expect(reader.emit).toHaveBeenCalledWith(
        ANNOTATION_EVENT_CHANNEL,
        expect.anything(),
      );
    });

    it('keeps writers-only events away from readers', async () => {
      const editor = client('s1');
      const reader = client('s2', { id: 11, name: 'bob', token: 't' });
      await subscribe(editor);
      await subscribe(reader);

      gateway.broadcastEvent(
        event({ visibility: RealtimeEventVisibility.WRITERS }),
      );

      expect(editor.emit).toHaveBeenCalled();
      expect(reader.emit).not.toHaveBeenCalled();
    });

    it('emits batch events on the batch channel, writers only', async () => {
      const editor = client('s1');
      const reader = client('s2', { id: 11, name: 'bob', token: 't' });
      await subscribe(editor);
      await subscribe(reader);

      gateway.broadcastEvent(
        event({
          kind: RealtimeEventKind.BATCH,
          visibility: RealtimeEventVisibility.WRITERS,
        }),
      );

      expect(editor.emit).toHaveBeenCalledWith(
        BATCH_EVENT_CHANNEL,
        expect.anything(),
      );
      expect(reader.emit).not.toHaveBeenCalled();
    });

    it('does not emit to other projects or after a disconnect', async () => {
      const editor = client('s1');
      await subscribe(editor, 43);
      gateway.broadcastEvent(event());
      expect(editor.emit).not.toHaveBeenCalled();

      await subscribe(editor, 42);
      gateway.handleDisconnect(editor);
      gateway.broadcastEvent(event());
      expect(editor.emit).not.toHaveBeenCalled();
    });
  });

  describe('revalidate', () => {
    it('disconnects when the token is no longer valid', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      jwt.verifyAsync.mockRejectedValueOnce(new Error('jwt expired'));

      await (gateway as any).revalidate(socket);

      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('disconnects when the token was revoked', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      tokenVersions.checkToken.mockRejectedValueOnce(new Error('revoked'));

      await (gateway as any).revalidate(socket);

      expect(socket.disconnect).toHaveBeenCalledWith(true);
    });

    it('keeps the connection while the token check is unavailable', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      tokenVersions.checkToken.mockRejectedValueOnce(
        new ServiceUnavailableException(),
      );

      await (gateway as any).revalidate(socket);

      expect(socket.disconnect).not.toHaveBeenCalled();
      gateway.broadcastEvent(event());
      expect(socket.emit).toHaveBeenCalled();
    });

    it('does not register again a client gone during the lookup', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      const done = (gateway as any).revalidate(socket);
      gateway.handleDisconnect(socket);
      await done;
      gateway.broadcastEvent(event());
      expect(socket.emit).not.toHaveBeenCalled();
    });

    it('drops the room when the read right is lost', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      delete rights[10][42];

      await (gateway as any).revalidate(socket);

      expect(socket.disconnect).not.toHaveBeenCalled();
      expect(socket.leave).toHaveBeenCalledWith('project:42');
      gateway.broadcastEvent(event());
      expect(socket.emit).not.toHaveBeenCalled();
    });

    it('keeps the room and refreshes the right when it changed', async () => {
      const socket = client('s1');
      await gateway.onSubscribe(socket, { projectId: 42 });
      rights[10][42] = GroupProjectRights.ADMIN;

      await (gateway as any).revalidate(socket);

      expect(socket.leave).not.toHaveBeenCalled();
      // The refreshed right still receives writers-only events.
      gateway.broadcastEvent(
        event({ visibility: RealtimeEventVisibility.WRITERS }),
      );
      expect(socket.emit).toHaveBeenCalled();
    });

    it('keeps the room on a transient rights lookup failure', async () => {
      let fail = false;
      const flakyLinks = {
        getHighestRightForProject: async (
          userId: number,
          projectId: number,
        ) => {
          if (fail) throw new Error('db gone');
          return rights[userId]?.[projectId]
            ? { rights: rights[userId][projectId] }
            : null;
        },
      } as unknown as ProjectAccessService;
      const g = new RealtimeGateway(
        jwt as unknown as JwtService,
        flakyLinks,
        tokenVersions as unknown as TokenVersionService,
        subscription as unknown as SubscriptionCheckService,
        events as unknown as Repository<AnnotationEvent>,
      );
      const socket = client('s1');
      await g.onSubscribe(socket, { projectId: 42 });
      fail = true;

      await (g as any).revalidate(socket);

      expect(socket.disconnect).not.toHaveBeenCalled();
      expect(socket.leave).not.toHaveBeenCalled();
      g.broadcastEvent(event());
      expect(socket.emit).toHaveBeenCalled();
    });
  });
});
