import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotContent } from '../BaseEntities/snapshot/entities/snapshot-content.entity';
import {
  SnapshotReport,
  SnapshotReportReason,
} from '../BaseEntities/snapshot/entities/snapshot-report.entity';
import { SnapshotModeration } from '../BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { PublishPolicyService } from '../publish-policy/publish-policy.service';
import { SNAPSHOT_HASH } from '../LinkModules/link-group-project/link-group-project.service';
import { truncateIp } from '../login-history/client-address';
import {
  ModerationReportsQuery,
  ModerationSnapshotsQuery,
} from './moderation.query';

/** Longest hash looked up: generated hashes are much shorter. */
const MAX_HASH_LENGTH = 128;

export interface ModerationSnapshotRow {
  id: number;
  title: string;
  hash: string;
  creator: string;
  authorName: string | null;
  listed: boolean;
  moderation: SnapshotModeration;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  projectId: number | null;
  projectTitle: string | null;
  /** Bytes of the stored workspace; null while not moved to the database. */
  size: number | null;
  openReports: number;
}

export interface ModerationReportRow {
  id: number;
  reason: SnapshotReportReason;
  message: string | null;
  network: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  snapshot: {
    id: number;
    title: string;
    hash: string;
    listed: boolean;
    moderation: SnapshotModeration;
  };
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Escapes LIKE wildcards so a search is matched literally. */
const likeLiteral = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Visitor reports and admin moderation of published snapshots
 * (root_repo_claude#37). Admin rights are checked by the controller.
 */
@Injectable()
export class ModerationService {
  constructor(
    @InjectRepository(Snapshot)
    private readonly snapshots: Repository<Snapshot>,
    @InjectRepository(SnapshotReport)
    private readonly reports: Repository<SnapshotReport>,
    private readonly publishPolicy: PublishPolicyService,
  ) {}

  /**
   * The id of the snapshot a public link serves, or null: publishing on,
   * well-formed hash, existing row, not taken down. Same rule as
   * `GET /snapshots/:hash`.
   */
  async findServableSnapshotId(hash: unknown): Promise<number | null> {
    if (
      typeof hash !== 'string' ||
      hash.length > MAX_HASH_LENGTH ||
      !SNAPSHOT_HASH.test(hash)
    ) {
      return null;
    }
    if (!(await this.publishPolicy.isPublishAllowed())) return null;
    const snapshot = await this.snapshots.findOne({
      where: { hash },
      select: { id: true, moderation: true },
    });
    if (!snapshot || snapshot.moderation === SnapshotModeration.TAKEN_DOWN) {
      return null;
    }
    return snapshot.id;
  }

  /**
   * Stores a visitor's report. 404 when the snapshot isn't served. A repeat
   * of an open report (same snapshot, reason and network) is not stored
   * twice.
   */
  async report(
    hash: string,
    reason: SnapshotReportReason,
    message: string | undefined,
    ip: string | undefined,
  ): Promise<void> {
    const snapshotId = await this.findServableSnapshotId(hash);
    if (snapshotId === null) throw new NotFoundException();
    const network = truncateIp(ip);
    const text = message?.trim() || null;
    const duplicate = await this.reports.findOne({
      where: {
        snapshotId,
        reason,
        network: network ?? IsNull(),
        message: text ?? IsNull(),
        resolvedAt: IsNull(),
      },
      select: { id: true },
    });
    if (duplicate) return;
    await this.reports.insert({ snapshotId, reason, message: text, network });
  }

  async listSnapshots(
    query: ModerationSnapshotsQuery,
  ): Promise<Page<ModerationSnapshotRow>> {
    const openReports =
      '(SELECT COUNT(*) FROM `snapshot_report` r WHERE r.snapshotId = s.id AND r.resolvedAt IS NULL)';
    const qb = this.snapshots
      .createQueryBuilder('s')
      .leftJoin('s.project', 'p')
      .leftJoin(SnapshotContent, 'c', 'c.snapshotId = s.id');
    if (query.search) {
      qb.andWhere('(s.title LIKE :search OR s.hash LIKE :search)', {
        search: `%${likeLiteral(query.search)}%`,
      });
    }
    if (query.moderation !== 'all') {
      qb.andWhere('s.moderation = :moderation', {
        moderation: query.moderation,
      });
    }
    if (query.listed !== 'all') {
      qb.andWhere('s.listed = :listed', { listed: query.listed === 'yes' });
    }
    if (query.reported) qb.andWhere(`${openReports} > 0`);

    const total = await qb.getCount();
    qb.select([
      's.id AS id',
      's.title AS title',
      's.hash AS hash',
      's.creator AS creator',
      's.authorName AS authorName',
      's.listed AS listed',
      's.moderation AS moderation',
      's.publishedAt AS publishedAt',
      's.created_at AS createdAt',
      's.updated_at AS updatedAt',
      'p.id AS projectId',
      'p.title AS projectTitle',
      'c.size AS size',
    ])
      .addSelect(openReports, 'openReports')
      .offset((query.page - 1) * query.pageSize)
      .limit(query.pageSize);
    if (query.reported) qb.orderBy('openReports', 'DESC');
    qb.addOrderBy('s.id', 'DESC');

    const raw = await qb.getRawMany();
    return {
      items: raw.map((row) => ({
        id: Number(row.id),
        title: row.title,
        hash: row.hash,
        creator: row.creator,
        authorName: row.authorName ?? null,
        listed: Boolean(Number(row.listed)),
        moderation: row.moderation,
        publishedAt: row.publishedAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        projectId: row.projectId === null ? null : Number(row.projectId),
        projectTitle: row.projectTitle ?? null,
        size: row.size === null ? null : Number(row.size),
        openReports: Number(row.openReports),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Sets the admin decision; optionally closes the snapshot's open reports. */
  async setModeration(
    snapshotId: number,
    moderation: SnapshotModeration,
    resolveReports = false,
  ): Promise<{ id: number; moderation: SnapshotModeration }> {
    const exists = await this.snapshots.exists({ where: { id: snapshotId } });
    if (!exists) throw new NotFoundException('Snapshot not found');
    await this.snapshots.manager.transaction(async (manager) => {
      await manager.update(Snapshot, { id: snapshotId }, { moderation });
      if (resolveReports) {
        await manager.update(
          SnapshotReport,
          { snapshotId, resolvedAt: IsNull() },
          { resolvedAt: new Date() },
        );
      }
    });
    return { id: snapshotId, moderation };
  }

  async listReports(
    query: ModerationReportsQuery,
  ): Promise<Page<ModerationReportRow>> {
    const qb = this.reports
      .createQueryBuilder('r')
      .innerJoin('r.snapshot', 's')
      .select([
        'r.id',
        'r.reason',
        'r.message',
        'r.network',
        'r.createdAt',
        'r.resolvedAt',
        's.id',
        's.title',
        's.hash',
        's.listed',
        's.moderation',
      ]);
    if (query.status === 'open') qb.andWhere('r.resolvedAt IS NULL');
    if (query.status === 'resolved') qb.andWhere('r.resolvedAt IS NOT NULL');
    if (query.snapshotId !== undefined) {
      qb.andWhere('r.snapshotId = :snapshotId', {
        snapshotId: query.snapshotId,
      });
    }
    const [items, total] = await qb
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();
    return {
      items: items.map(({ snapshot, ...report }) => ({
        ...report,
        snapshot: {
          id: snapshot.id,
          title: snapshot.title,
          hash: snapshot.hash,
          listed: snapshot.listed,
          moderation: snapshot.moderation,
        },
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Marks reports as handled. Already resolved ones keep their date. */
  async resolveReports(ids: number[]): Promise<{ resolved: number }> {
    if (ids.length === 0) return { resolved: 0 };
    const found = await this.reports.count({ where: { id: In(ids) } });
    if (found === 0) throw new NotFoundException('Report not found');
    const result = await this.reports.update(
      { id: In(ids), resolvedAt: IsNull() },
      { resolvedAt: new Date() },
    );
    return { resolved: result.affected ?? 0 };
  }
}
