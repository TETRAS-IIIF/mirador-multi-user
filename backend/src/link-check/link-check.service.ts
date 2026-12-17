import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { promises as fs } from 'fs';
import * as path from 'path';
import { LinkCheck } from './entities/link-check.entity';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { User } from '../BaseEntities/users/entities/user.entity';
import { LinkManifestGroup } from '../LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { LinkMediaGroup } from '../LinkModules/link-media-group/entities/link-media-group.entity';
import { LinkUserGroup } from '../LinkModules/link-user-group/entities/link-user-group.entity';
import { LinkManifestGroupService } from '../LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkMediaGroupService } from '../LinkModules/link-media-group/link-media-group.service';
import { EmailServerService } from '../utils/email/email.service';
import {
  LinkMailItem,
  linkCheckMail,
} from '../utils/email/templates/linkCheckMail';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { UPLOAD_FOLDER } from '../utils/constants';
import { manifestOrigin, mediaOrigin } from '../enum/origins';
import { ActionType } from '../enum/actions';
import { CheckResult, Fetcher, LinkKind, checkLink } from './link-checker';
import { LinkCheckConfig, linkCheckConfig } from './link-check.config';
import { LinkEvent, LinkState, nextLinkState } from './link-check.state';
import {
  LINK_PROBLEMS,
  LinkCheckSummary,
  LinkResource,
  LinkStatus,
} from './link-check.types';

/** A linked item to check. */
interface LinkItem {
  type: LinkResource;
  id: number;
  url: string;
  title: string;
  idCreator: number;
  kind: LinkKind;
}

/** A change the owner is told about. */
interface Notice {
  row: LinkCheck;
  event: Exclude<LinkEvent, null>;
  item: LinkMailItem;
  owner: number;
}

export interface RunReport {
  checked: number;
  fetched: number;
  broken: number;
  suspect: number;
  mailsSent: number;
  durationMs: number;
}

/** Results reused within a run: same URL and kind are fetched once. */
const taskKey = (item: LinkItem) =>
  `${item.kind.resource}|${item.kind.resource === 'media' ? item.kind.mediaType : ''}|${item.url}`;

const rowKey = (type: LinkResource, id: number) => `${type}:${id}`;

const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
};

/** After this many unreachable URLs in a row, a host is taken as down. */
const HOST_DOWN_AFTER = 3;
/** Pause between two requests to the same host, in ms. */
const HOST_DELAY_MS = 200;
/** A user's "check now" is answered from the last result if this recent. */
const MANUAL_MIN_INTERVAL_MS = 60_000;

/** Every string of a JSON document (ids, URLs...). */
function collectStrings(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, into));
  else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => collectStrings(v, into));
  }
  return into;
}

export function toSummary(row: LinkCheck): LinkCheckSummary {
  return {
    status: row.status,
    problem: row.problem,
    httpStatus: row.httpStatus,
    lastCheckedAt: row.lastCheckedAt,
    brokenSince: row.brokenSince,
    brokenMediaCount: row.brokenMediaCount,
  };
}

@Injectable()
export class LinkCheckService {
  private readonly logger = new CustomLogger();
  private running: Promise<RunReport> | null = null;
  /** For tests: HTTP client and waits. */
  fetcher?: Fetcher;
  sleep?: (ms: number) => Promise<void>;

  constructor(
    @InjectRepository(LinkCheck)
    private readonly checks: Repository<LinkCheck>,
    @InjectRepository(Manifest)
    private readonly manifests: Repository<Manifest>,
    @InjectRepository(Media)
    private readonly medias: Repository<Media>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly manifestLinks: LinkManifestGroupService,
    private readonly mediaLinks: LinkMediaGroupService,
    private readonly mail: EmailServerService,
  ) {}

  isRunning(): boolean {
    return this.running !== null;
  }

  /** Runs the daily check, unless one is already running (then joins it). */
  runAll(config: LinkCheckConfig = linkCheckConfig()): Promise<RunReport> {
    if (!this.running) {
      this.running = this.doRun(config).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async linkedItems(): Promise<LinkItem[]> {
    const [manifests, medias] = await Promise.all([
      this.manifests.find({
        where: { origin: manifestOrigin.LINK },
        select: { id: true, url: true, title: true, idCreator: true },
      }),
      // Soft-deleted media are left out by find().
      this.medias.find({
        where: { origin: mediaOrigin.LINK },
        select: {
          id: true,
          url: true,
          title: true,
          idCreator: true,
          mediaTypes: true,
        },
      }),
    ]);
    return [
      ...manifests
        .filter((m) => m.url)
        .map((m) => ({
          type: LinkResource.MANIFEST,
          id: m.id,
          url: m.url,
          title: m.title,
          idCreator: Number(m.idCreator),
          kind: { resource: 'manifest' } as LinkKind,
        })),
      ...medias
        .filter((m) => m.url)
        .map((m) => ({
          type: LinkResource.MEDIA,
          id: m.id,
          url: m.url,
          title: m.title,
          idCreator: Number(m.idCreator),
          kind: { resource: 'media', mediaType: m.mediaTypes } as LinkKind,
        })),
    ];
  }

  /**
   * Checks each distinct URL once. Hosts are checked in parallel (up to
   * `concurrency`), the URLs of one host one after the other; once a host
   * looks down, its other URLs get the same result without being fetched.
   */
  private async fetchAll(
    items: LinkItem[],
    config: LinkCheckConfig,
  ): Promise<{ results: Map<string, CheckResult>; fetched: number }> {
    const byHost = new Map<string, LinkItem[]>();
    const seen = new Set<string>();
    for (const item of items) {
      const key = taskKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      const host = hostOf(item.url);
      byHost.set(host, [...(byHost.get(host) ?? []), item]);
    }
    const results = new Map<string, CheckResult>();
    let fetched = 0;
    const sleep =
      this.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    const options = {
      frontendOrigin: config.frontendOrigin,
      attempts: config.attempts,
      backoffMs: (n: number) =>
        config.backoffMs[Math.min(n, config.backoffMs.length) - 1] ?? 0,
      timeoutMs: config.timeoutMs,
      fetcher: this.fetcher,
      sleep,
    };
    const hosts = [...byHost.values()];
    const worker = async () => {
      for (let group = hosts.shift(); group; group = hosts.shift()) {
        let unreachableInARow = 0;
        let last: CheckResult | null = null;
        for (const [index, item] of group.entries()) {
          if (unreachableInARow >= HOST_DOWN_AFTER && last) {
            results.set(taskKey(item), last);
            continue;
          }
          if (index > 0) await sleep(HOST_DELAY_MS);
          const result = await checkLink(item.url, item.kind, options);
          fetched++;
          results.set(taskKey(item), result);
          unreachableInARow =
            result.problem === 'unreachable' ? unreachableInARow + 1 : 0;
          last = result;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(config.concurrency, hosts.length) }, () =>
        worker(),
      ),
    );
    return { results, fetched };
  }

  private async doRun(config: LinkCheckConfig): Promise<RunReport> {
    const started = Date.now();
    const now = new Date();
    const items = await this.linkedItems();
    const rows = await this.checks.find();
    const previous = new Map(
      rows.map((r) => [rowKey(r.resourceType, r.resourceId), r]),
    );
    const { results, fetched } = await this.fetchAll(items, config);

    const notices: Notice[] = [];
    const kept = new Set<string>();
    const brokenMediaUrls = new Set<string>();
    for (const item of items) {
      const key = rowKey(item.type, item.id);
      kept.add(key);
      let prev = previous.get(key) ?? null;
      // A new URL starts afresh.
      if (prev && prev.url !== item.url) prev = null;
      const { state, event } = nextLinkState(
        prev,
        results.get(taskKey(item))!,
        now,
        { brokenAfter: config.brokenAfter },
      );
      const row = await this.save(item.type, item.id, item.url, state);
      if (
        item.type === LinkResource.MEDIA &&
        state.status === LinkStatus.BROKEN
      ) {
        brokenMediaUrls.add(item.url);
      }
      if (event) {
        notices.push({
          row,
          event,
          owner: item.idCreator,
          item: {
            kind: item.type,
            title: item.title,
            url: item.url,
            problem: state.problem,
            httpStatus: state.httpStatus,
          },
        });
      }
    }

    await this.markCreatedManifests(
      brokenMediaUrls,
      previous,
      kept,
      notices,
      now,
    );

    const stale = rows.filter(
      (r) => !kept.has(rowKey(r.resourceType, r.resourceId)),
    );
    if (stale.length) await this.checks.remove(stale);

    const mailsSent = await this.notify(notices, config);
    const states = await this.checks.find({ select: { status: true } });
    const report: RunReport = {
      checked: items.length,
      fetched,
      broken: states.filter((s) => s.status === LinkStatus.BROKEN).length,
      suspect: states.filter((s) => s.status === LinkStatus.SUSPECT).length,
      mailsSent,
      durationMs: Date.now() - started,
    };
    this.logger.log(`Link check: ${JSON.stringify(report)}`);
    return report;
  }

  /**
   * Manifests created in MMU embed the URL of their media: those using a
   * broken media are broken too ("media_unavailable").
   */
  private async markCreatedManifests(
    brokenMediaUrls: Set<string>,
    previous: Map<string, LinkCheck>,
    kept: Set<string>,
    notices: Notice[],
    now: Date,
  ): Promise<void> {
    const created = await this.manifests.find({
      where: { origin: manifestOrigin.CREATE },
      select: {
        id: true,
        title: true,
        idCreator: true,
        hash: true,
        path: true,
      },
    });
    const root = path.resolve(UPLOAD_FOLDER);
    for (const manifest of created) {
      const key = rowKey(LinkResource.MANIFEST, manifest.id);
      const prev = previous.get(key) ?? null;
      if (!brokenMediaUrls.size && !prev) continue;
      let count = 0;
      if (brokenMediaUrls.size) {
        const file = path.resolve(
          root,
          manifest.hash ?? '',
          manifest.path ?? '',
        );
        if (!file.startsWith(root + path.sep)) continue;
        try {
          const strings = collectStrings(
            JSON.parse(await fs.readFile(file, 'utf8')),
            new Set(),
          );
          count = [...brokenMediaUrls].filter((u) => strings.has(u)).length;
        } catch (error) {
          this.logger.warn(
            `Link check: manifest ${manifest.id} not readable: ${(error as Error).message}`,
          );
          if (prev) kept.add(key);
          continue;
        }
      }
      if (!count && !prev) continue;
      const result: CheckResult = count
        ? {
            problem: 'media_unavailable',
            httpStatus: null,
            detail: `${count} broken media`,
          }
        : { problem: null, httpStatus: null, detail: null };
      const { state, event } = nextLinkState(prev, result, now, {
        brokenAfter: 1,
        brokenMediaCount: count || null,
      });
      let row: LinkCheck | null = null;
      if (count) {
        kept.add(key);
        row = await this.save(LinkResource.MANIFEST, manifest.id, '', state);
      }
      if (event) {
        notices.push({
          row: row ?? prev!,
          event,
          owner: Number(manifest.idCreator),
          item: {
            kind: 'manifest',
            title: manifest.title,
            url: '',
            problem: state.problem ?? 'media_unavailable',
            httpStatus: null,
            brokenMediaCount: count || prev?.brokenMediaCount,
          },
        });
      }
    }
  }

  private async save(
    type: LinkResource,
    id: number,
    url: string,
    state: LinkState,
  ): Promise<LinkCheck> {
    const existing = await this.checks.findOne({
      where: { resourceType: type, resourceId: id },
    });
    return this.checks.save({
      ...(existing ?? {}),
      resourceType: type,
      resourceId: id,
      url,
      ...state,
    } as LinkCheck);
  }

  /** One digest per owner. Returns the number of mails sent. */
  private async notify(
    notices: Notice[],
    config: LinkCheckConfig,
  ): Promise<number> {
    if (!notices.length) return 0;
    const byOwner = new Map<number, Notice[]>();
    for (const n of notices) {
      byOwner.set(n.owner, [...(byOwner.get(n.owner) ?? []), n]);
    }
    const canMail = config.mails && Boolean(process.env.SMTP_DOMAIN);
    const owners = await this.users.find({
      where: { id: In([...byOwner.keys()]) },
    });
    let sent = 0;
    for (const owner of owners) {
      const list = byOwner.get(owner.id) ?? [];
      const broken = list.filter((n) => n.event === 'broke');
      if (!canMail || owner.linkCheckMails === false) continue;
      try {
        const mail = linkCheckMail({
          name: owner.name,
          language: owner.preferredLanguage,
          broken: broken.map((n) => n.item),
          recovered: list
            .filter((n) => n.event === 'recovered')
            .map((n) => n.item),
          appUrl: process.env.FRONTEND_URL ?? '',
        });
        await this.mail.sendMail({
          to: owner.mail,
          subject: mail.subject,
          body: mail.html,
          text: mail.text,
        });
        sent++;
        // Told once: the next runs stay quiet until it works again.
        const notifiedAt = new Date();
        for (const n of broken) {
          if (n.row?.id) await this.checks.update(n.row.id, { notifiedAt });
        }
      } catch (error) {
        this.logger.error(
          `Link check: mail to user ${owner.id} failed: ${(error as Error).message}`,
          (error as Error).stack ?? '',
        );
      }
    }
    return sent;
  }

  /** Throws a 403 unless the user can read the item. */
  private async assertCanRead(
    type: LinkResource,
    id: number,
    userId: number,
  ): Promise<void> {
    let allowed = false;
    const service =
      type === LinkResource.MANIFEST ? this.manifestLinks : this.mediaLinks;
    try {
      await service.checkPolicies(ActionType.READ, userId, id, async () => {
        allowed = true;
      });
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
    }
    if (!allowed) {
      throw new ForbiddenException('You do not have access to this item.');
    }
  }

  /**
   * Checks one item now, for a user who can read it (e.g. after Mirador
   * failed to load it). Never makes a link "broken" by itself.
   */
  async checkNow(
    type: LinkResource,
    id: number,
    userId: number,
    config: LinkCheckConfig = linkCheckConfig(),
  ): Promise<LinkCheckSummary> {
    await this.assertCanRead(type, id, userId);
    const item =
      type === LinkResource.MANIFEST
        ? await this.manifests.findOne({ where: { id } })
        : await this.medias.findOne({ where: { id } });
    if (!item) throw new NotFoundException();
    const isLink =
      type === LinkResource.MANIFEST
        ? (item as Manifest).origin === manifestOrigin.LINK
        : (item as Media).origin === mediaOrigin.LINK;
    if (!isLink || !item.url) {
      throw new BadRequestException('Only linked items are checked.');
    }
    let prev = await this.checks.findOne({
      where: { resourceType: type, resourceId: id },
    });
    if (prev && prev.url !== item.url) prev = null;
    if (
      prev?.lastCheckedAt &&
      Date.now() - new Date(prev.lastCheckedAt).getTime() <
        MANUAL_MIN_INTERVAL_MS
    ) {
      return toSummary(prev);
    }
    const kind: LinkKind =
      type === LinkResource.MANIFEST
        ? { resource: 'manifest' }
        : { resource: 'media', mediaType: (item as Media).mediaTypes };
    const result = await checkLink(item.url, kind, {
      frontendOrigin: config.frontendOrigin,
      attempts: Math.min(config.attempts, 2),
      backoffMs: () => 1_000,
      timeoutMs: config.timeoutMs,
      fetcher: this.fetcher,
      sleep: this.sleep,
    });
    const { state } = nextLinkState(prev, result, new Date(), {
      brokenAfter: config.brokenAfter,
      manual: true,
    });
    return toSummary(await this.save(type, id, item.url, state));
  }

  /**
   * Checks the linked manifest at `url` that the user can read (Mirador
   * failed to load it): says whether it is down or refused by CORS.
   * 404 when the user can read no linked manifest with that URL.
   */
  async checkManifestUrl(
    url: string,
    userId: number,
    config: LinkCheckConfig = linkCheckConfig(),
  ): Promise<LinkCheckSummary & { manifestId: number; title: string }> {
    const candidates = await this.manifests.find({
      where: { origin: manifestOrigin.LINK, url },
      select: { id: true, title: true },
      order: { id: 'ASC' },
      take: 20,
    });
    for (const manifest of candidates) {
      try {
        await this.assertCanRead(LinkResource.MANIFEST, manifest.id, userId);
      } catch (error) {
        if (error instanceof ForbiddenException) continue;
        throw error;
      }
      const summary = await this.checkNow(
        LinkResource.MANIFEST,
        manifest.id,
        userId,
        config,
      );
      return { ...summary, manifestId: manifest.id, title: manifest.title };
    }
    throw new NotFoundException(
      'No linked manifest you can read has this URL.',
    );
  }

  /**
   * Broken links among the manifests and media the user can read, by id.
   * Suspect links stay hidden from users (they may be temporary).
   */
  async problemsFor(userId: number): Promise<{
    manifests: Record<number, LinkCheckSummary>;
    media: Record<number, LinkCheckSummary>;
  }> {
    const visible = (type: LinkResource) => {
      const link =
        type === LinkResource.MANIFEST ? LinkManifestGroup : LinkMediaGroup;
      const column = type === LinkResource.MANIFEST ? 'manifest' : 'media';
      return this.checks
        .createQueryBuilder('lc')
        .where('lc.resourceType = :type', { type })
        .andWhere('lc.status = :status', { status: LinkStatus.BROKEN })
        .andWhere(
          (qb) =>
            `EXISTS ${qb
              .subQuery()
              .select('1')
              .from(link, 'l')
              .innerJoin(LinkUserGroup, 'lug', 'lug.user_group = l.user_group')
              .where(`l.${column} = lc.resourceId`)
              .andWhere('lug.user_id = :userId')
              .getQuery()}`,
        )
        .setParameter('userId', userId)
        .getMany();
    };
    const [manifests, media] = await Promise.all([
      visible(LinkResource.MANIFEST),
      visible(LinkResource.MEDIA),
    ]);
    const byId = (rows: LinkCheck[]) =>
      Object.fromEntries(rows.map((r) => [r.resourceId, toSummary(r)]));
    return { manifests: byId(manifests), media: byId(media) };
  }

  /** Admin list of links that are not ok, with their internal details. */
  async adminList(query: {
    status?: unknown;
    problem?: unknown;
    page?: unknown;
    size?: unknown;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const size = Math.min(200, Math.max(1, Number(query.size) || 50));
    const qb = this.checks
      .createQueryBuilder('lc')
      .orderBy('lc.status', 'ASC')
      .addOrderBy('lc.brokenSince', 'ASC')
      .addOrderBy('lc.id', 'ASC');
    const status = typeof query.status === 'string' ? query.status : '';
    if ((Object.values(LinkStatus) as string[]).includes(status)) {
      qb.where('lc.status = :status', { status });
    } else {
      qb.where('lc.status != :ok', { ok: LinkStatus.OK });
    }
    const problem = typeof query.problem === 'string' ? query.problem : '';
    if ((LINK_PROBLEMS as readonly string[]).includes(problem)) {
      qb.andWhere('lc.problem = :problem', { problem });
    }
    const [rows, total] = await qb
      .skip((page - 1) * size)
      .take(size)
      .getManyAndCount();
    const ids = (type: LinkResource) =>
      rows.filter((r) => r.resourceType === type).map((r) => r.resourceId);
    const [manifests, medias] = await Promise.all([
      ids(LinkResource.MANIFEST).length
        ? this.manifests.find({
            where: { id: In(ids(LinkResource.MANIFEST)) },
            select: { id: true, title: true, idCreator: true, origin: true },
          })
        : [],
      ids(LinkResource.MEDIA).length
        ? this.medias.find({
            where: { id: In(ids(LinkResource.MEDIA)) },
            select: { id: true, title: true, idCreator: true },
          })
        : [],
    ]);
    const info = new Map<string, { title: string; idCreator: number }>([
      ...manifests.map(
        (m) => [rowKey(LinkResource.MANIFEST, m.id), m] as [string, Manifest],
      ),
      ...medias.map(
        (m) => [rowKey(LinkResource.MEDIA, m.id), m] as [string, Media],
      ),
    ]);
    return {
      items: rows.map((r) => {
        const item = info.get(rowKey(r.resourceType, r.resourceId));
        return {
          ...r,
          title: item?.title ?? null,
          idCreator: item ? Number(item.idCreator) : null,
        };
      }),
      total,
      page,
      size,
      running: this.isRunning(),
    };
  }

  async getPreferences(userId: number) {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, linkCheckMails: true },
    });
    if (!user) throw new NotFoundException();
    return { linkCheckMails: user.linkCheckMails !== false };
  }

  async setPreferences(userId: number, linkCheckMails: boolean) {
    await this.users.update(userId, { linkCheckMails });
    return { linkCheckMails };
  }
}
