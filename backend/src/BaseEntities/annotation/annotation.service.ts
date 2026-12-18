import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  DataSource,
  EntityManager,
  In,
  IsNull,
  Not,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import {
  Annotation,
  AnnotationOrigin,
  AnnotationStatus,
} from './entities/annotation.entity';
import {
  AnnotationBatch,
  AnnotationBatchStatus,
} from './entities/annotation-batch.entity';
import { AnnotationPage } from '../annotation-page/entities/annotation-page.entity';
import {
  AnnotationRejection,
  RejectionReason,
} from './entities/annotation-rejection.entity';
import {
  buildAnnotationPage,
  pageItems,
  stripMmuFields,
  annotationVersion,
  toClientAnnotation,
  withAcceptProvenance,
  withoutAcceptProvenance,
  withCreatedDate,
} from './annotation.utils';
import {
  canvasOfPage,
  deriveSearchFields,
  escapeLike,
  pageOfCanvas,
  SEARCH_FIELDS_VERSION,
} from './annotation-search.utils';
import {
  AnnotationSearchDto,
  AnnotationSearchScope,
} from './dto/annotation-search.dto';
import { ReviewAction, ReviewActionResult } from './review-actions';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import {
  AnnotationFilterDto,
  CreateAnnotationDto,
  UpdateAnnotationDto,
} from './dto/annotation.dto';
import {
  CreateAnnotationBatchDto,
  UpdateAnnotationBatchDto,
} from './dto/annotation-batch.dto';
import { AnnotationEvent } from '../../realtime/entities/annotation-event.entity';
import {
  annotationEventInput,
  batchEventInput,
  NewRealtimeEvent,
} from '../../realtime/realtime.contract';
import { RealtimeEventService } from '../../realtime/realtime-event.service';

export interface RequestUser {
  id: number;
  name?: string;
}

/** Who is calling: the user, and whether the call comes from the assistant. */
export interface Caller extends RequestUser {
  assistant?: boolean;
}

/** The event contract's `by` field for a caller. */
const eventBy = (caller: Caller) => ({
  id: caller.id,
  name: caller.name ?? null,
});

/**
 * A person changes an AI annotation: remember the assistant's version the
 * first time. Call before replacing `content`.
 */
export function markHumanEdit(row: Annotation) {
  if (row.originalContent == null) row.originalContent = row.content;
  row.editedByHuman = true;
}

/** Batch name as stored: trimmed, null when empty or absent. */
export const batchTitle = (title: string | null | undefined) =>
  title?.trim() || null;

/** Days a deleted or rejected annotation stays restorable before purge. */
export const DEFAULT_TRASH_DAYS = 30;

/** `ANNOTATION_TRASH_DAYS`, or the default when unset or invalid. */
export function trashDays(raw = process.env.ANNOTATION_TRASH_DAYS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_TRASH_DAYS;
  const days = Number(raw);
  return Number.isFinite(days) && days >= 0 ? days : DEFAULT_TRASH_DAYS;
}

/** How often deleted annotations older than the trash delay are purged. */
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Rows per INSERT when copying a project's annotations. */
const COPY_CHUNK = 100;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

const emptyPage = (annotationPageId: string) => ({
  id: annotationPageId,
  type: 'AnnotationPage',
  items: [],
});

@Injectable()
export class AnnotationService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new CustomLogger();
  private purgeTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Annotation)
    private readonly annotations: Repository<Annotation>,
    @InjectRepository(AnnotationPage)
    private readonly pages: Repository<AnnotationPage>,
    @InjectRepository(AnnotationBatch)
    private readonly batches: Repository<AnnotationBatch>,
    @InjectRepository(AnnotationRejection)
    private readonly rejections: Repository<AnnotationRejection>,
    private readonly realtime: RealtimeEventService,
  ) {}

  // ─── Realtime event log ────────────────────────────────────────────────────

  /**
   * Writes the event log row inside the current transaction, so the log
   * commits or rolls back with the data change. `pending` collects the rows
   * to broadcast once the transaction is over (see `broadcastEvents`).
   */
  private async recordEvent(
    m: EntityManager,
    input: NewRealtimeEvent,
    pending: AnnotationEvent[],
  ): Promise<void> {
    const event = await this.realtime.record(m, input);
    // A faked RealtimeEventService (unit tests) records nothing.
    if (event) pending.push(event);
  }

  /** Sends the logged events to the connected clients, after the commit. */
  private broadcastEvents(pending: AnnotationEvent[]): void {
    if (pending.length > 0) this.realtime.broadcast(pending);
  }

  // ─── Legacy page JSON → rows ───────────────────────────────────────────────

  /** Splits pages saved by older versions into rows once the tables exist. */
  async onApplicationBootstrap() {
    try {
      const migrated = await this.migrateLegacyPages();
      if (migrated > 0) {
        this.logger.log(`Split ${migrated} annotation page(s) into rows`);
      }
      const refreshed = await this.refreshSearchFields();
      if (refreshed > 0) {
        this.logger.log(`Search fields filled for ${refreshed} annotation(s)`);
      }
    } catch (error) {
      // Expected on the first start, before `just migration run`.
      this.logger.warn(
        `Annotation rows not migrated yet (${error.message}). Run the migrations; pages are also split on first access.`,
      );
    }
    await this.purgeTrashSafely();
    this.purgeTimer = setInterval(
      () => void this.purgeTrashSafely(),
      PURGE_INTERVAL_MS,
    );
    this.purgeTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.purgeTimer) clearInterval(this.purgeTimer);
  }

  private async purgeTrashSafely() {
    try {
      const purged = await this.purgeTrash();
      if (purged > 0) {
        this.logger.log(`Purged ${purged} deleted annotation(s)`);
      }
    } catch (error) {
      this.logger.warn(`Deleted annotations not purged (${error.message})`);
    }
  }

  /**
   * Removes for good the annotations deleted or rejected more than `days`
   * days ago. Live annotations are never touched.
   */
  async purgeTrash(days = trashDays()): Promise<number> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await this.annotations
      .createQueryBuilder()
      .delete()
      .from(Annotation)
      .where('deletedAt IS NOT NULL')
      .andWhere('deletedAt < :cutoff', { cutoff })
      .execute();
    return result.affected ?? 0;
  }

  /** Soft delete: the rows leave every read but can be restored. */
  private async trash(m: EntityManager, ids: number[], caller: Caller) {
    if (ids.length === 0) return;
    await m.update(
      Annotation,
      { id: In(ids) },
      { deletedAt: new Date(), deletedById: caller.id },
    );
  }

  /**
   * A new annotation reuses the id of a deleted one (e.g. Mirador's own
   * undo): the deleted copy goes for good, so the unique key is free.
   */
  private async dropTrashed(
    m: EntityManager,
    projectId: number,
    annotationId: string,
  ) {
    await m.delete(Annotation, {
      projectId,
      annotationId,
      deletedAt: Not(IsNull()),
    });
  }

  /** Splits every page not yet stored as rows. Idempotent. */
  async migrateLegacyPages(projectId?: number): Promise<number> {
    const pending = await this.pages.find({
      select: { id: true, projectId: true, annotationPageId: true },
      where: {
        migratedToRows: false,
        ...(projectId !== undefined ? { projectId } : {}),
      },
    });
    for (const page of pending) {
      await this.withPage(page.projectId, page.annotationPageId, async () => {
        return undefined;
      });
    }
    return pending.length;
  }

  /**
   * Fills the search columns of rows saved before they existed (or before
   * the derivation changed). Raw SQL: neither `version` nor `updatedAt`
   * moves, so open pages don't see a conflict.
   */
  async refreshSearchFields(chunk = 500): Promise<number> {
    let total = 0;
    for (;;) {
      const rows: { id: number; content: any }[] = await this.annotations
        .createQueryBuilder('a')
        .select(['a.id', 'a.content'])
        .where('a.searchFieldsVersion < :v', { v: SEARCH_FIELDS_VERSION })
        .orderBy('a.id', 'ASC')
        .limit(chunk)
        .getMany();
      if (rows.length === 0) return total;
      for (const row of rows) {
        const f = deriveSearchFields(row.content);
        await this.dataSource.query(
          'UPDATE `annotation` SET `searchText` = ?, `creatorName` = ?, `tags` = ?, `uncertain` = ?, `hasSources` = ?, `confidence` = ?, `annotatedAt` = ?, `searchFieldsVersion` = ?, `updatedAt` = `updatedAt` WHERE `id` = ?',
          [
            f.searchText,
            f.creatorName,
            JSON.stringify(f.tags),
            f.uncertain ? 1 : 0,
            f.hasSources ? 1 : 0,
            f.confidence,
            f.annotatedAt,
            f.searchFieldsVersion,
            row.id,
          ],
        );
      }
      total += rows.length;
    }
  }

  private async splitLegacyPage(m: EntityManager, page: AnnotationPage) {
    const skipped: string[] = [];
    for (const item of pageItems(page.content)) {
      if (!item || typeof item !== 'object') continue;
      const annotationId = item.id
        ? String(item.id)
        : `${page.annotationPageId}/${uuidv4()}`;
      const result = await m
        .createQueryBuilder()
        .insert()
        .into(Annotation)
        .values({
          annotationId,
          projectId: page.projectId,
          annotationPageId: page.annotationPageId,
          content: { ...stripMmuFields(item), id: annotationId },
          status: AnnotationStatus.PUBLISHED,
          origin: AnnotationOrigin.HUMAN,
          // A raw insert skips the entity hooks.
          ...deriveSearchFields(item),
        })
        .orIgnore()
        .execute();
      const affected =
        result.raw?.affectedRows ?? result.raw?.[0]?.affectedRows;
      if (affected === 0) skipped.push(annotationId);
    }
    await m.update(AnnotationPage, page.id, { migratedToRows: true });
    page.migratedToRows = true;
    if (skipped.length) {
      this.logger.warn(
        `Page ${page.annotationPageId} (project ${page.projectId}): duplicate annotation ids kept once: ${skipped.join(', ')}`,
      );
    }
  }

  // ─── Page lock and cache ───────────────────────────────────────────────────

  /**
   * Runs `fn` in a transaction holding a write lock on the page row, so two
   * writers on the same canvas are serialized instead of overwriting each
   * other. Splits a legacy page first, and rewrites the page JSON cache
   * (published annotations only) at the end.
   */
  async withPage<T>(
    projectId: number,
    annotationPageId: string,
    fn: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    // Created outside the transaction: concurrent INSERT IGNOREs of the same
    // key inside transactions deadlock on MariaDB.
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(AnnotationPage)
      .values({
        projectId,
        annotationPageId,
        content: emptyPage(annotationPageId) as any,
        migratedToRows: true,
      })
      .orIgnore()
      .execute();
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.dataSource.transaction((m) =>
          this.runLocked(m, projectId, annotationPageId, fn),
        );
      } catch (error) {
        const deadlock =
          error?.code === 'ER_LOCK_DEADLOCK' ||
          error?.driverError?.code === 'ER_LOCK_DEADLOCK';
        if (!deadlock || attempt >= 3) throw error;
      }
    }
  }

  private async runLocked<T>(
    m: EntityManager,
    projectId: number,
    annotationPageId: string,
    fn: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    const page = await m
      .getRepository(AnnotationPage)
      .createQueryBuilder('page')
      .setLock('pessimistic_write')
      .where('page.projectId = :projectId', { projectId })
      .andWhere('page.annotationPageId = :annotationPageId', {
        annotationPageId,
      })
      .getOne();
    if (!page) {
      throw new NotFoundException(
        `Annotation page ${annotationPageId} vanished`,
      );
    }
    if (!page.migratedToRows) {
      await this.splitLegacyPage(m, page);
    }
    const result = await fn(m);
    const published = await m.find(Annotation, {
      where: {
        projectId,
        annotationPageId,
        status: AnnotationStatus.PUBLISHED,
      },
    });
    await m.update(AnnotationPage, page.id, {
      content: buildAnnotationPage(annotationPageId, published, {
        forExport: true,
      }) as any,
    });
    return result;
  }

  private async ensureProjectMigrated(projectId: number) {
    const pending = await this.pages.count({
      where: { projectId, migratedToRows: false },
    });
    if (pending > 0) await this.migrateLegacyPages(projectId);
  }

  // ─── Page-level API (kept for annotation-page routes) ─────────────────────

  /** Same shape as the former `find()`: [] or one AnnotationPage row. */
  async getPage(
    projectId: number,
    annotationPageId: string,
    includeDrafts = false,
  ) {
    let page = await this.pages.findOne({
      where: { projectId, annotationPageId },
    });
    if (!page) return [];
    if (!page.migratedToRows) {
      await this.withPage(projectId, annotationPageId, async () => undefined);
      page = await this.pages.findOne({ where: { id: page.id } });
    }
    const rows = await this.annotations.find({
      where: {
        projectId,
        annotationPageId,
        ...(includeDrafts ? {} : { status: AnnotationStatus.PUBLISHED }),
      },
    });
    return [
      {
        id: page.id,
        projectId,
        annotationPageId,
        content: buildAnnotationPage(annotationPageId, rows),
      },
    ];
  }

  /** All pages of a project, rebuilt from rows. */
  async getProjectPages(
    projectId: number,
    { includeDrafts = false, forExport = false } = {},
  ) {
    await this.ensureProjectMigrated(projectId);
    const pages = await this.pages.find({ where: { projectId } });
    const rows = await this.annotations.find({
      where: {
        projectId,
        ...(includeDrafts && !forExport
          ? {}
          : { status: AnnotationStatus.PUBLISHED }),
      },
    });
    const byPage = new Map<string, Annotation[]>();
    for (const row of rows) {
      const list = byPage.get(row.annotationPageId) ?? [];
      list.push(row);
      byPage.set(row.annotationPageId, list);
    }
    return pages.map((page) => ({
      id: page.id,
      projectId,
      annotationPageId: page.annotationPageId,
      content: buildAnnotationPage(
        page.annotationPageId,
        byPage.get(page.annotationPageId) ?? [],
        { forExport },
      ),
    }));
  }

  /**
   * Whole-page write from older clients. Annotations in the page are created
   * or updated, published ones missing from it are deleted. Drafts are never
   * deleted by this route.
   */
  async replacePage(
    projectId: number,
    annotationPageId: string,
    content: any,
    caller: Caller,
  ) {
    const movedFrom = new Set<string>();
    const pending: AnnotationEvent[] = [];
    await this.withPage(projectId, annotationPageId, async (m) => {
      const onPage = await m.find(Annotation, {
        where: { projectId, annotationPageId },
      });
      const keep = new Set<string>();
      for (const item of pageItems(content)) {
        if (!item || typeof item !== 'object') continue;
        const annotationId = item.id
          ? String(item.id)
          : `${annotationPageId}/${uuidv4()}`;
        keep.add(annotationId);
        const next = { ...stripMmuFields(item), id: annotationId };
        const row =
          onPage.find((r) => r.annotationId === annotationId) ??
          (await m.findOne(Annotation, { where: { projectId, annotationId } }));
        if (!row) {
          await this.dropTrashed(m, projectId, annotationId);
          const saved = await m.save(
            m.create(Annotation, {
              annotationId,
              projectId,
              annotationPageId,
              content: next,
              status: AnnotationStatus.PUBLISHED,
              origin: AnnotationOrigin.HUMAN,
              createdById: caller.id,
            }),
          );
          await this.recordEvent(
            m,
            annotationEventInput(
              saved,
              'created',
              eventBy(caller),
              this.toSummary(saved),
            ),
            pending,
          );
          continue;
        }
        let changed = false;
        if (row.annotationPageId !== annotationPageId) {
          movedFrom.add(row.annotationPageId);
          row.annotationPageId = annotationPageId;
          changed = true;
        }
        if (JSON.stringify(row.content) !== JSON.stringify(next)) {
          if (row.origin === AnnotationOrigin.AI) markHumanEdit(row);
          row.content = next;
          changed = true;
        }
        const saved = await m.save(row);
        if (changed) {
          await this.recordEvent(
            m,
            annotationEventInput(
              saved,
              'updated',
              eventBy(caller),
              this.toSummary(saved),
            ),
            pending,
          );
        }
      }
      const stale = onPage.filter(
        (r) =>
          !keep.has(r.annotationId) && r.status === AnnotationStatus.PUBLISHED,
      );
      await this.trash(
        m,
        stale.map((r) => r.id),
        caller,
      );
      for (const row of stale) {
        await this.recordEvent(
          m,
          annotationEventInput(row, 'deleted', eventBy(caller)),
          pending,
        );
      }
    });
    this.broadcastEvents(pending);
    for (const other of movedFrom) {
      await this.withPage(projectId, other, async () => undefined);
    }
    return this.getPage(projectId, annotationPageId, true);
  }

  async deletePage(
    projectId: number,
    annotationPageId: string,
    caller: Caller,
  ) {
    const pending: AnnotationEvent[] = [];
    const result = await this.dataSource.transaction(async (m) => {
      // Tombstones for the rows the delete removes (the live ones; trashed
      // rows already left their tombstone when they were deleted).
      const rows = await m.find(Annotation, {
        where: { projectId, annotationPageId },
      });
      await m.delete(Annotation, { projectId, annotationPageId });
      for (const row of rows) {
        await this.recordEvent(
          m,
          annotationEventInput(row, 'deleted', eventBy(caller)),
          pending,
        );
      }
      return m.delete(AnnotationPage, { projectId, annotationPageId });
    });
    this.broadcastEvents(pending);
    return result;
  }

  // ─── Project duplication ──────────────────────────────────────────────────

  /**
   * Copies the annotations of `fromProjectId` into `toProjectId` (a project
   * just created as its duplicate), in one transaction: either everything is
   * copied or nothing is.
   *
   * - Every annotation page, and every live annotation (published and drafts)
   *   with the same `annotationId`: ids are unique per project only, and the
   *   workspace and the content refer to them.
   * - Review state and authorship are kept (status, origin, model, creator,
   *   acceptance, human edits, original AI content, dates): the copy shows
   *   the same history. `version` restarts at 1.
   * - Batches that live annotations belong to are copied too, with new ids:
   *   accepting or reverting a batch acts on every row with its id, so the
   *   two projects must not share one. A batch still running in the source
   *   is `done` in the copy: nothing will write to it.
   * - Deleted (trashed) annotations and rejection records are not copied:
   *   they belong to the review history of the source project.
   */
  async copyProjectAnnotations(fromProjectId: number, toProjectId: number) {
    await this.ensureProjectMigrated(fromProjectId);
    return this.dataSource.transaction(async (m) => {
      const pages = await m.find(AnnotationPage, {
        where: { projectId: fromProjectId },
        order: { id: 'ASC' },
      });
      const rows = await m.find(Annotation, {
        where: { projectId: fromProjectId },
        order: { id: 'ASC' },
      });

      const batchIds = [
        ...new Set(
          rows.map((r) => r.batchId).filter((id): id is number => id != null),
        ),
      ];
      const newBatchId = new Map<number, number>();
      if (batchIds.length) {
        const batches = await m.find(AnnotationBatch, {
          where: { id: In(batchIds), projectId: fromProjectId },
          order: { id: 'ASC' },
        });
        for (const batch of batches) {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { id, projectId, ...fields } = batch;
          const copy = await m.save(
            m.create(AnnotationBatch, {
              ...fields,
              projectId: toProjectId,
              status:
                batch.status === AnnotationBatchStatus.RUNNING
                  ? AnnotationBatchStatus.DONE
                  : batch.status,
            }),
          );
          newBatchId.set(id, copy.id);
        }
      }

      for (const chunk of chunks(pages, COPY_CHUNK)) {
        await m.insert(
          AnnotationPage,
          chunk.map((page) => ({
            projectId: toProjectId,
            annotationPageId: page.annotationPageId,
            content: page.content,
            migratedToRows: page.migratedToRows,
          })),
        );
      }

      for (const chunk of chunks(rows, COPY_CHUNK)) {
        await m.insert(
          Annotation,
          chunk.map((row) => ({
            annotationId: row.annotationId,
            projectId: toProjectId,
            annotationPageId: row.annotationPageId,
            content: row.content,
            status: row.status,
            origin: row.origin,
            batchId:
              row.batchId == null
                ? null
                : (newBatchId.get(row.batchId) ?? null),
            createdById: row.createdById,
            acceptedById: row.acceptedById,
            acceptedByName: row.acceptedByName,
            acceptedAt: row.acceptedAt,
            editedByHuman: row.editedByHuman,
            originalContent: row.originalContent,
            model: row.model,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            // A plain insert skips the entity hooks.
            ...deriveSearchFields(row.content),
          })),
        );
      }

      return {
        pages: pages.length,
        annotations: rows.length,
        batches: newBatchId.size,
      };
    });
  }

  // ─── One annotation at a time ─────────────────────────────────────────────

  private async findRow(projectId: number, annotationId: string) {
    const row = await this.annotations.findOne({
      where: { projectId, annotationId },
    });
    if (!row) {
      throw new NotFoundException(
        `Annotation ${annotationId} not found in project ${projectId}`,
      );
    }
    return row;
  }

  async getOne(projectId: number, annotationId: string) {
    await this.ensureProjectMigrated(projectId);
    return this.toSummary(await this.findRow(projectId, annotationId));
  }

  async create(dto: CreateAnnotationDto, caller: Caller) {
    const projectId = Number(dto.projectId);
    if (!dto.annotationPageId) {
      throw new BadRequestException('annotationPageId is required');
    }
    if (!dto.content || typeof dto.content !== 'object') {
      throw new BadRequestException('content must be a W3C annotation');
    }
    const content = stripMmuFields(dto.content);
    const annotationId = String(
      content.id ?? `${dto.annotationPageId}/${uuidv4()}`,
    );
    const origin =
      caller.assistant || dto.origin === AnnotationOrigin.AI
        ? AnnotationOrigin.AI
        : AnnotationOrigin.HUMAN;
    // Whatever the assistant writes is a draft: only a person publishes.
    const status =
      origin === AnnotationOrigin.AI
        ? AnnotationStatus.DRAFT
        : (dto.status ?? AnnotationStatus.PUBLISHED);

    let batchId: number | null = null;
    if (dto.batchId !== undefined && dto.batchId !== null) {
      const batch = await this.batches.findOne({
        where: { id: Number(dto.batchId) },
      });
      if (!batch || batch.projectId !== projectId) {
        throw new BadRequestException('Unknown batch for this project');
      }
      batchId = batch.id;
    }

    const pending: AnnotationEvent[] = [];
    const row = await this.withPage(
      projectId,
      dto.annotationPageId,
      async (m) => {
        const existing = await m.findOne(Annotation, {
          where: { projectId, annotationId },
        });
        if (existing) {
          throw new ConflictException(
            `Annotation ${annotationId} already exists in project ${projectId}`,
          );
        }
        await this.dropTrashed(m, projectId, annotationId);
        const saved = await m.save(
          m.create(Annotation, {
            annotationId,
            projectId,
            annotationPageId: dto.annotationPageId,
            content: { ...content, id: annotationId },
            status,
            origin,
            batchId,
            model: origin === AnnotationOrigin.AI ? (dto.model ?? null) : null,
            createdById: caller.id,
          }),
        );
        if (batchId !== null) {
          await m.increment(
            AnnotationBatch,
            { id: batchId },
            'proposedCount',
            1,
          );
        }
        await this.recordEvent(
          m,
          annotationEventInput(
            saved,
            'created',
            eventBy(caller),
            this.toSummary(saved),
          ),
          pending,
        );
        return saved;
      },
    );
    this.broadcastEvents(pending);
    return this.toSummary(row);
  }

  async update(
    projectId: number,
    annotationId: string,
    dto: UpdateAnnotationDto,
    caller: Caller,
  ) {
    const found = await this.findRow(projectId, annotationId);
    const pending: AnnotationEvent[] = [];
    const row = await this.withPage(
      projectId,
      found.annotationPageId,
      async (m) => {
        const fresh = await m.findOne(Annotation, { where: { id: found.id } });
        if (!fresh)
          throw new NotFoundException(`Annotation ${annotationId} not found`);
        if (caller.assistant && fresh.status !== AnnotationStatus.DRAFT) {
          throw new ForbiddenException('The assistant can only change drafts');
        }
        if (
          dto.expectedVersion &&
          dto.expectedVersion !== annotationVersion(fresh)
        ) {
          throw new ConflictException({
            message:
              'This annotation was changed by someone else since you opened it.',
            current: toClientAnnotation(fresh),
          });
        }
        let contentChanged = false;
        if (dto.content !== undefined) {
          if (!dto.content || typeof dto.content !== 'object') {
            throw new BadRequestException('content must be a W3C annotation');
          }
          const next = {
            ...stripMmuFields(dto.content),
            id: fresh.annotationId,
          };
          if (JSON.stringify(next) !== JSON.stringify(fresh.content)) {
            if (!caller.assistant && fresh.origin === AnnotationOrigin.AI) {
              markHumanEdit(fresh);
            }
            fresh.content = next;
            contentChanged = true;
          }
        }
        let accepted = false;
        if (
          dto.status === AnnotationStatus.PUBLISHED &&
          fresh.status === AnnotationStatus.DRAFT
        ) {
          if (caller.assistant) {
            throw new ForbiddenException('Only a person can publish a draft');
          }
          this.applyAccept(fresh, caller);
          accepted = true;
        } else if (
          dto.status === AnnotationStatus.DRAFT &&
          fresh.status === AnnotationStatus.PUBLISHED
        ) {
          throw new BadRequestException(
            'A published annotation cannot go back to draft',
          );
        }
        const saved = await m.save(fresh);
        if (accepted || contentChanged) {
          await this.recordEvent(
            m,
            annotationEventInput(
              saved,
              accepted ? 'accepted' : 'updated',
              eventBy(caller),
              this.toSummary(saved),
            ),
            pending,
          );
        }
        return saved;
      },
    );
    this.broadcastEvents(pending);
    return this.toSummary(row);
  }

  /**
   * Deletes one annotation (soft delete, see `restore`). A person deleting
   * an assistant draft rejects it: what was wrong (optional) is recorded for
   * the quality figures.
   */
  async remove(
    projectId: number,
    annotationId: string,
    caller: Caller,
    rejection: { reason?: RejectionReason; comment?: string } = {},
  ) {
    const found = await this.findRow(projectId, annotationId);
    if (caller.assistant && found.status !== AnnotationStatus.DRAFT) {
      throw new ForbiddenException('The assistant can only delete drafts');
    }
    const rejected =
      !caller.assistant &&
      found.status === AnnotationStatus.DRAFT &&
      found.origin === AnnotationOrigin.AI;
    const kind =
      rejected && found.batchId
        ? ((await this.batches.findOne({ where: { id: found.batchId } }))
            ?.kind ?? null)
        : null;
    const pending: AnnotationEvent[] = [];
    await this.withPage(projectId, found.annotationPageId, async (m) => {
      await this.trash(m, [found.id], caller);
      // Tombstone: the log keeps the trace of the deletion, without content.
      await this.recordEvent(
        m,
        annotationEventInput(found, 'deleted', eventBy(caller)),
        pending,
      );
      if (rejected) {
        await m.save(
          m.create(AnnotationRejection, {
            projectId,
            annotationId,
            batchId: found.batchId ?? null,
            model: found.model ?? null,
            kind,
            reason: rejection.reason ?? null,
            comment: rejection.comment?.trim() || null,
            rejectedById: caller.id,
          }),
        );
      }
    });
    this.broadcastEvents(pending);
    return { deleted: 1, rejected };
  }

  /**
   * Brings back a deleted or rejected annotation (undo), as it was. For a
   * rejected assistant draft, the rejection recorded for the quality
   * figures is dropped. Already live: returned as is.
   */
  async restore(projectId: number, annotationId: string, caller: Caller) {
    const found = await this.annotations.findOne({
      where: { projectId, annotationId },
      withDeleted: true,
    });
    if (!found) {
      throw new NotFoundException(
        `Annotation ${annotationId} not found in project ${projectId}`,
      );
    }
    if (caller.assistant && found.status !== AnnotationStatus.DRAFT) {
      throw new ForbiddenException('The assistant can only restore drafts');
    }
    if (found.deletedAt === null) return this.toSummary(found);
    const row = await this.withPage(
      projectId,
      found.annotationPageId,
      async (m) => {
        await m.update(
          Annotation,
          { id: found.id },
          { deletedAt: null, deletedById: null },
        );
        if (
          found.origin === AnnotationOrigin.AI &&
          found.status === AnnotationStatus.DRAFT
        ) {
          const last = await m.findOne(AnnotationRejection, {
            where: { projectId, annotationId },
            order: { id: 'DESC' },
          });
          if (last) await m.delete(AnnotationRejection, { id: last.id });
        }
        return m.findOne(Annotation, { where: { id: found.id } });
      },
    );
    return this.toSummary(row);
  }

  /**
   * Undoes an accept: the annotation goes back to draft. Only for drafts a
   * person accepted (`acceptedById` set), never for annotations created as
   * published. `expectedVersion` refuses it (409) if someone saved since.
   */
  async unaccept(
    projectId: number,
    annotationId: string,
    caller: Caller,
    expectedVersion?: string,
  ) {
    if (caller.assistant) {
      throw new ForbiddenException('Only a person can undo an accept');
    }
    const found = await this.findRow(projectId, annotationId);
    const row = await this.withPage(
      projectId,
      found.annotationPageId,
      async (m) => {
        const fresh = await m.findOne(Annotation, { where: { id: found.id } });
        if (!fresh) {
          throw new NotFoundException(`Annotation ${annotationId} not found`);
        }
        if (fresh.status === AnnotationStatus.DRAFT) return fresh;
        if (fresh.acceptedById == null) {
          throw new BadRequestException(
            'Only an accepted draft can go back to draft',
          );
        }
        if (expectedVersion && expectedVersion !== annotationVersion(fresh)) {
          throw new ConflictException({
            message:
              'This annotation was changed by someone else since it was accepted.',
            current: toClientAnnotation(fresh),
          });
        }
        fresh.status = AnnotationStatus.DRAFT;
        fresh.acceptedById = null;
        fresh.acceptedByName = null;
        fresh.acceptedAt = null;
        fresh.content = withoutAcceptProvenance(fresh.content);
        return m.save(fresh);
      },
    );
    return this.toSummary(row);
  }

  /**
   * One review action over a list of annotations of a project: each id is
   * handled on its own, so one failure (gone, changed, not a draft) does not
   * stop the others. Results come back in the order of `ids`.
   */
  async reviewActions(
    projectId: number,
    action: ReviewAction,
    ids: string[],
    caller: Caller,
    options: {
      reason?: RejectionReason;
      comment?: string;
      expectedVersions?: Record<string, string>;
    } = {},
  ): Promise<ReviewActionResult[]> {
    await this.ensureProjectMigrated(projectId);
    const results: ReviewActionResult[] = [];
    for (const id of ids) {
      try {
        results.push(
          await this.reviewAction(projectId, action, id, caller, options),
        );
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        results.push({
          id,
          ok: false,
          status: error.getStatus(),
          message: error.message,
        });
      }
    }
    return results;
  }

  private async reviewAction(
    projectId: number,
    action: ReviewAction,
    id: string,
    caller: Caller,
    options: {
      reason?: RejectionReason;
      comment?: string;
      expectedVersions?: Record<string, string>;
    },
  ): Promise<ReviewActionResult> {
    switch (action) {
      case 'accept':
        return {
          id,
          ok: true,
          annotation: await this.accept(projectId, id, caller),
        };
      case 'unaccept':
        return {
          id,
          ok: true,
          annotation: await this.unaccept(
            projectId,
            id,
            caller,
            options.expectedVersions?.[id],
          ),
        };
      case 'restore':
        return {
          id,
          ok: true,
          annotation: await this.restore(projectId, id, caller),
        };
      case 'reject': {
        const row = await this.findRow(projectId, id);
        if (row.status !== AnnotationStatus.DRAFT) {
          throw new BadRequestException(`Annotation ${id} is not a draft`);
        }
        const { rejected } = await this.remove(projectId, id, caller, options);
        return { id, ok: true, rejected };
      }
      case 'delete': {
        const { rejected } = await this.remove(projectId, id, caller, options);
        return { id, ok: true, rejected };
      }
    }
  }

  /**
   * Quality of the assistant per model, over these projects: drafts
   * accepted as they were, accepted after a person edited them, still
   * waiting, and rejected (with the reasons given).
   */
  async reviewStats(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const rows: {
      model: string | null;
      status: string;
      edited: string;
      count: string;
    }[] = await this.annotations
      .createQueryBuilder('a')
      .select('a.model', 'model')
      .addSelect('a.status', 'status')
      .addSelect('a.editedByHuman', 'edited')
      .addSelect('COUNT(*)', 'count')
      .where('a.projectId IN (:...ids)', { ids: projectIds })
      .andWhere('a.origin = :ai', { ai: AnnotationOrigin.AI })
      .groupBy('a.model')
      .addGroupBy('a.status')
      .addGroupBy('a.editedByHuman')
      .getRawMany();
    const rejected: {
      model: string | null;
      reason: string | null;
      count: string;
    }[] = await this.rejections
      .createQueryBuilder('r')
      .select('r.model', 'model')
      .addSelect('r.reason', 'reason')
      .addSelect('COUNT(*)', 'count')
      .where('r.projectId IN (:...ids)', { ids: projectIds })
      .groupBy('r.model')
      .addGroupBy('r.reason')
      .getRawMany();

    type Stat = {
      model: string | null;
      accepted: number;
      edited: number;
      waiting: number;
      rejected: number;
      reasons: Record<string, number>;
    };
    const byModel = new Map<string, Stat>();
    const stat = (model: string | null) => {
      const key = model ?? '';
      let s = byModel.get(key);
      if (!s) {
        s = {
          model,
          accepted: 0,
          edited: 0,
          waiting: 0,
          rejected: 0,
          reasons: {},
        };
        byModel.set(key, s);
      }
      return s;
    };
    for (const r of rows) {
      const s = stat(r.model);
      const n = Number(r.count);
      if (r.status === AnnotationStatus.DRAFT) s.waiting += n;
      else if (Number(r.edited)) s.edited += n;
      else s.accepted += n;
    }
    for (const r of rejected) {
      const s = stat(r.model);
      const n = Number(r.count);
      s.rejected += n;
      const reason = r.reason ?? 'none';
      s.reasons[reason] = (s.reasons[reason] ?? 0) + n;
    }
    return [...byModel.values()].sort(
      (x, y) =>
        y.accepted +
        y.edited +
        y.rejected -
        (x.accepted + x.edited + x.rejected),
    );
  }

  /** The assistant's version of an annotation a person changed, and now. */
  async getOriginal(projectId: number, annotationId: string) {
    const row = await this.findRow(projectId, annotationId);
    return {
      status: row.status,
      original: row.originalContent
        ? stripMmuFields(row.originalContent)
        : null,
      current: toClientAnnotation(row),
    };
  }

  async accept(projectId: number, annotationId: string, caller: Caller) {
    if (caller.assistant) {
      throw new ForbiddenException('Only a person can publish a draft');
    }
    const found = await this.findRow(projectId, annotationId);
    const pending: AnnotationEvent[] = [];
    const row = await this.withPage(
      projectId,
      found.annotationPageId,
      async (m) => {
        const fresh = await m.findOne(Annotation, { where: { id: found.id } });
        if (fresh.status === AnnotationStatus.DRAFT) {
          this.applyAccept(fresh, caller);
          await m.save(fresh);
          await this.recordEvent(
            m,
            annotationEventInput(
              fresh,
              'accepted',
              eventBy(caller),
              this.toSummary(fresh),
            ),
            pending,
          );
        }
        return fresh;
      },
    );
    this.broadcastEvents(pending);
    return this.toSummary(row);
  }

  private applyAccept(row: Annotation, caller: Caller) {
    const at = new Date();
    row.status = AnnotationStatus.PUBLISHED;
    row.acceptedById = caller.id;
    row.acceptedByName = caller.name?.slice(0, 300) || null;
    row.acceptedAt = at;
    row.content = withAcceptProvenance(
      row.content,
      row.model,
      caller.name,
      at,
      row.origin === AnnotationOrigin.AI,
    );
  }

  // ─── Queries and bulk actions ─────────────────────────────────────────────

  private filterWhere(filter: AnnotationFilterDto) {
    return {
      projectId: Number(filter.projectId),
      ...(filter.annotationPageId
        ? { annotationPageId: filter.annotationPageId }
        : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.origin ? { origin: filter.origin } : {}),
      ...(filter.batchId !== undefined && filter.batchId !== null
        ? { batchId: Number(filter.batchId) }
        : {}),
    };
  }

  async list(filter: AnnotationFilterDto) {
    await this.ensureProjectMigrated(Number(filter.projectId));
    const rows = await this.annotations.find({
      where: this.filterWhere(filter),
      order: { id: 'ASC' },
    });
    return rows.map((row) => this.toSummary(row));
  }

  async count(filter: AnnotationFilterDto) {
    await this.ensureProjectMigrated(Number(filter.projectId));
    const count = await this.annotations.count({
      where: this.filterWhere(filter),
    });
    return { count };
  }

  /** Draft count per canvas page, for the window counters. */
  async countByPage(filter: AnnotationFilterDto) {
    await this.ensureProjectMigrated(Number(filter.projectId));
    const rows: { annotationPageId: string; count: string }[] =
      await this.annotations
        .createQueryBuilder('a')
        .select('a.annotationPageId', 'annotationPageId')
        .addSelect('COUNT(*)', 'count')
        .where(this.filterWhere(filter))
        .groupBy('a.annotationPageId')
        .getRawMany();
    return Object.fromEntries(
      rows.map((r) => [r.annotationPageId, Number(r.count)]),
    );
  }

  /**
   * A short token per page that changes whenever what `getPage` serves for
   * it may have changed: a create, an edit (`version`), a move, a delete or
   * restore (`deletedAt`, deleted rows included), an accept or unaccept
   * (`status`). The viewer polls it and reloads a page only when its token
   * moved. Pages without any row are left out.
   */
  async pageVersions(
    projectId: number,
    annotationPageIds: string[],
    includeDrafts: boolean,
  ): Promise<Record<string, string>> {
    if (annotationPageIds.length === 0) return {};
    await this.ensureProjectMigrated(projectId);
    const query = this.annotations
      .createQueryBuilder('a')
      .withDeleted()
      .select('a.annotationPageId', 'annotationPageId')
      .addSelect('COUNT(*)', 'total')
      .addSelect('SUM(a.deletedAt IS NULL)', 'live')
      .addSelect('MAX(a.id)', 'maxId')
      .addSelect('SUM(a.version)', 'versions')
      .addSelect('MAX(a.updatedAt)', 'updatedAt')
      .addSelect('MAX(a.deletedAt)', 'deletedAt')
      .where('a.projectId = :projectId', { projectId })
      .andWhere('a.annotationPageId IN (:...annotationPageIds)', {
        annotationPageIds,
      });
    if (!includeDrafts) {
      query.andWhere('a.status = :status', {
        status: AnnotationStatus.PUBLISHED,
      });
    }
    const rows: Record<string, unknown>[] = await query
      .groupBy('a.annotationPageId')
      .getRawMany();
    const stamp = (value: unknown) =>
      value instanceof Date ? value.toISOString() : String(value ?? '');
    return Object.fromEntries(
      rows.map((r) => [
        String(r.annotationPageId),
        [r.total, r.live, r.maxId, r.versions, r.updatedAt, r.deletedAt]
          .map(stamp)
          .join('.'),
      ]),
    );
  }

  /** Runs `fn` on the matching rows, page by page, each under its lock. */
  private async forEachPage(
    rows: Annotation[],
    fn: (m: EntityManager, pageRows: Annotation[]) => Promise<void>,
  ) {
    const byPage = new Map<string, Annotation[]>();
    for (const row of rows) {
      const key = `${row.projectId}\u0000${row.annotationPageId}`;
      byPage.set(key, [...(byPage.get(key) ?? []), row]);
    }
    for (const pageRows of byPage.values()) {
      const { projectId, annotationPageId } = pageRows[0];
      await this.withPage(projectId, annotationPageId, async (m) => {
        // Re-read under the lock: rows may have changed since the query.
        const fresh = await m.find(Annotation, {
          where: { id: In(pageRows.map((r) => r.id)) },
        });
        if (fresh.length) await fn(m, fresh);
      });
    }
  }

  async bulkDelete(filter: AnnotationFilterDto, caller: Caller) {
    if (!filter.status && !filter.origin && filter.batchId === undefined) {
      throw new BadRequestException(
        'Bulk delete needs at least one of status, origin or batchId',
      );
    }
    const effective = caller.assistant
      ? { ...filter, status: AnnotationStatus.DRAFT }
      : filter;
    await this.ensureProjectMigrated(Number(filter.projectId));
    const rows = await this.annotations.find({
      where: this.filterWhere(effective),
    });
    let deleted = 0;
    const pending: AnnotationEvent[] = [];
    await this.forEachPage(rows, async (m, pageRows) => {
      const targets = pageRows.filter(
        (r) => !caller.assistant || r.status === AnnotationStatus.DRAFT,
      );
      const ids = targets.map((r) => r.id);
      await this.trash(m, ids, caller);
      for (const row of targets) {
        await this.recordEvent(
          m,
          annotationEventInput(row, 'deleted', eventBy(caller)),
          pending,
        );
      }
      deleted += ids.length;
    });
    this.broadcastEvents(pending);
    return { deleted };
  }

  async bulkAccept(filter: AnnotationFilterDto, caller: Caller) {
    if (caller.assistant) {
      throw new ForbiddenException('Only a person can publish a draft');
    }
    await this.ensureProjectMigrated(Number(filter.projectId));
    const rows = await this.annotations.find({
      where: this.filterWhere({ ...filter, status: AnnotationStatus.DRAFT }),
    });
    let accepted = 0;
    const pending: AnnotationEvent[] = [];
    await this.forEachPage(rows, async (m, pageRows) => {
      for (const row of pageRows) {
        if (row.status !== AnnotationStatus.DRAFT) continue;
        this.applyAccept(row, caller);
        await m.save(row);
        await this.recordEvent(
          m,
          annotationEventInput(
            row,
            'accepted',
            eventBy(caller),
            this.toSummary(row),
          ),
          pending,
        );
        accepted += 1;
      }
    });
    this.broadcastEvents(pending);
    return { accepted };
  }

  // ─── Batches ──────────────────────────────────────────────────────────────

  async createBatch(dto: CreateAnnotationBatchDto, caller: Caller) {
    const pending: AnnotationEvent[] = [];
    const batch = await this.dataSource.transaction(async (m) => {
      const saved = await m.save(
        m.create(AnnotationBatch, {
          projectId: Number(dto.projectId),
          createdById: caller.id,
          kind: dto.kind,
          title: batchTitle(dto.title),
          scope: dto.scope ?? null,
          model: dto.model,
          instructions: dto.instructions ?? null,
          status: AnnotationBatchStatus.RUNNING,
        }),
      );
      await this.recordEvent(
        m,
        batchEventInput(saved, 'created', eventBy(caller)),
        pending,
      );
      return saved;
    });
    this.broadcastEvents(pending);
    return this.batchSummary(batch);
  }

  async findBatch(id: number) {
    const batch = await this.batches.findOne({ where: { id: Number(id) } });
    if (!batch) throw new NotFoundException(`Batch ${id} not found`);
    return batch;
  }

  async getBatch(id: number) {
    return this.batchSummary(await this.findBatch(id));
  }

  async listBatches(projectId: number) {
    const batches = await this.batches.find({
      where: { projectId: Number(projectId) },
      order: { id: 'DESC' },
    });
    return Promise.all(batches.map((b) => this.batchSummary(b)));
  }

  /**
   * Batches of these projects, newest first, with their counts in one
   * query: drafts waiting, published, edited by a person, and rejected
   * (proposed but no longer there).
   */
  async listBatchesWithCounts(projectIds: number[], limit = 200) {
    if (projectIds.length === 0) return [];
    const batches = await this.batches.find({
      where: { projectId: In(projectIds) },
      order: { id: 'DESC' },
      take: limit,
    });
    if (batches.length === 0) return [];
    const rows: {
      batchId: number;
      status: string;
      edited: string;
      count: string;
    }[] = await this.annotations
      .createQueryBuilder('a')
      .select('a.batchId', 'batchId')
      .addSelect('a.status', 'status')
      .addSelect('SUM(a.editedByHuman)', 'edited')
      .addSelect('COUNT(*)', 'count')
      .where('a.batchId IN (:...ids)', { ids: batches.map((b) => b.id) })
      .groupBy('a.batchId')
      .addGroupBy('a.status')
      .getRawMany();
    const counts = new Map<
      number,
      { draft: number; published: number; editedByHuman: number }
    >();
    for (const r of rows) {
      const c = counts.get(Number(r.batchId)) ?? {
        draft: 0,
        published: 0,
        editedByHuman: 0,
      };
      if (r.status === AnnotationStatus.DRAFT) c.draft += Number(r.count);
      else c.published += Number(r.count);
      c.editedByHuman += Number(r.edited ?? 0);
      counts.set(Number(r.batchId), c);
    }
    return batches.map((batch) => {
      const c = counts.get(batch.id) ?? {
        draft: 0,
        published: 0,
        editedByHuman: 0,
      };
      return {
        ...batch,
        counts: {
          ...c,
          rejected: Math.max(0, batch.proposedCount - c.draft - c.published),
        },
      };
    });
  }

  async updateBatch(id: number, dto: UpdateAnnotationBatchDto, caller: Caller) {
    const pending: AnnotationEvent[] = [];
    const batch = await this.dataSource.transaction(async (m) => {
      const found = await m.findOne(AnnotationBatch, {
        where: { id: Number(id) },
      });
      if (!found) throw new NotFoundException(`Batch ${id} not found`);
      let statusChanged = false;
      if (dto.status !== undefined) {
        const allowed = [
          AnnotationBatchStatus.RUNNING,
          AnnotationBatchStatus.DONE,
          AnnotationBatchStatus.CANCELLED,
        ];
        if (!allowed.includes(dto.status)) {
          throw new BadRequestException(
            'Use POST /annotation-batch/:id/revert to revert a batch',
          );
        }
        if (found.status === AnnotationBatchStatus.REVERTED) {
          throw new BadRequestException('This batch was reverted');
        }
        statusChanged = found.status !== dto.status;
        found.status = dto.status;
      }
      if (dto.title !== undefined) found.title = batchTitle(dto.title);
      if (dto.inputTokens !== undefined)
        found.inputTokens = Number(dto.inputTokens);
      if (dto.outputTokens !== undefined) {
        found.outputTokens = Number(dto.outputTokens);
      }
      const saved = await m.save(found);
      if (statusChanged) {
        await this.recordEvent(
          m,
          batchEventInput(saved, 'status-changed', eventBy(caller)),
          pending,
        );
      }
      return saved;
    });
    this.broadcastEvents(pending);
    return this.batchSummary(batch);
  }

  async acceptBatch(id: number, caller: Caller) {
    const batch = await this.findBatch(id);
    const result = await this.bulkAccept(
      { projectId: batch.projectId, batchId: batch.id },
      caller,
    );
    const summary = await this.getBatch(id);
    // The per-annotation events went out with bulkAccept (one transaction per
    // page); the batch event is logged after them, in its own transaction.
    const event = await this.realtime.recordStandalone(
      batchEventInput(summary, 'accepted', eventBy(caller), summary.counts),
    );
    if (event) this.broadcastEvents([event]);
    return { ...result, batch: summary };
  }

  /**
   * Deletes what a batch wrote. Annotations a person edited are kept unless
   * `force` is set; `dryRun` only reports what would happen, so the client
   * can ask first.
   */
  async revertBatch(
    id: number,
    {
      force = false,
      dryRun = false,
      caller,
    }: { force?: boolean; dryRun?: boolean; caller?: Caller },
  ) {
    const batch = await this.findBatch(id);
    const rows = await this.annotations.find({ where: { batchId: batch.id } });
    const toDelete = rows.filter((r) => force || !r.editedByHuman);
    const kept = rows.length - toDelete.length;
    if (dryRun) {
      return {
        deleted: 0,
        wouldDelete: toDelete.length,
        keptHumanEdited: kept,
      };
    }
    let deleted = 0;
    const by = caller ? eventBy(caller) : { id: 0, name: null };
    const pending: AnnotationEvent[] = [];
    await this.forEachPage(toDelete, async (m, pageRows) => {
      const targets = pageRows.filter(
        (r) => r.batchId === batch.id && (force || !r.editedByHuman),
      );
      const ids = targets.map((r) => r.id);
      if (ids.length) {
        await m.update(
          Annotation,
          { id: In(ids) },
          { deletedAt: new Date(), deletedById: caller?.id ?? null },
        );
        for (const row of targets) {
          await this.recordEvent(
            m,
            annotationEventInput(row, 'deleted', by),
            pending,
          );
        }
        deleted += ids.length;
      }
    });
    batch.status = AnnotationBatchStatus.REVERTED;
    await this.batches.save(batch);
    const summary = await this.batchSummary(batch);
    // Logged after the per-page deletes, in its own transaction (the deletes
    // themselves span one transaction per page).
    const event = await this.realtime.recordStandalone(
      batchEventInput(batch, 'reverted', by, summary.counts),
    );
    if (event) pending.push(event);
    this.broadcastEvents(pending);
    return {
      deleted,
      keptHumanEdited: kept,
      batch: summary,
    };
  }

  private async batchSummary(batch: AnnotationBatch) {
    const rows: { status: string; editedByHuman: number; count: string }[] =
      await this.annotations
        .createQueryBuilder('a')
        .select('a.status', 'status')
        .addSelect('a.editedByHuman', 'editedByHuman')
        .addSelect('COUNT(*)', 'count')
        .where('a.batchId = :id', { id: batch.id })
        .groupBy('a.status')
        .addGroupBy('a.editedByHuman')
        .getRawMany();
    const counts = { draft: 0, published: 0, editedByHuman: 0 };
    for (const r of rows) {
      const n = Number(r.count);
      if (r.status === AnnotationStatus.DRAFT) counts.draft += n;
      else counts.published += n;
      if (Number(r.editedByHuman)) counts.editedByHuman += n;
    }
    return { ...batch, counts };
  }

  // ─── Annotations page: search across projects ─────────────────────────────

  /**
   * Rows the scope lets the user see: published ones of readable projects,
   * drafts only where the user can write.
   */
  private visibleRows(scope: AnnotationSearchScope, projectIds?: number[]) {
    const readable = projectIds
      ? scope.readable.filter((id) => projectIds.includes(id))
      : scope.readable;
    const writable = scope.writable.filter((id) => readable.includes(id));
    const qb = this.annotations.createQueryBuilder('a');
    if (readable.length === 0) return qb.where('1 = 0');
    qb.where('a.projectId IN (:...readable)', { readable });
    qb.andWhere(
      new Brackets((w) => {
        w.where('a.status = :published', {
          published: AnnotationStatus.PUBLISHED,
        });
        if (writable.length) {
          w.orWhere('a.projectId IN (:...writable)', { writable });
        }
      }),
    );
    return qb;
  }

  private applySearchFilters(
    qb: SelectQueryBuilder<Annotation>,
    dto: AnnotationSearchDto,
  ) {
    const dateExpr = 'COALESCE(a.annotatedAt, a.createdAt)';
    if (dto.status) qb.andWhere('a.status = :status', { status: dto.status });
    if (dto.origin) qb.andWhere('a.origin = :origin', { origin: dto.origin });
    if (dto.batchIds?.length) {
      qb.andWhere('a.batchId IN (:...batchIds)', { batchIds: dto.batchIds });
    }
    if (dto.models?.length) {
      qb.andWhere('a.model IN (:...models)', { models: dto.models });
    }
    if (dto.creators?.length) {
      qb.andWhere('a.creatorName IN (:...creators)', {
        creators: dto.creators,
      });
    }
    if (dto.canvases?.length) {
      qb.andWhere('a.annotationPageId IN (:...pages)', {
        pages: dto.canvases.map(pageOfCanvas),
      });
    }
    if (dto.tags?.length) {
      qb.andWhere(
        new Brackets((w) => {
          dto.tags.forEach((tag, i) =>
            w.orWhere(`JSON_CONTAINS(a.tags, JSON_QUOTE(:tag${i}))`, {
              [`tag${i}`]: tag,
            }),
          );
        }),
      );
    }
    if (dto.uncertain) qb.andWhere('a.uncertain = 1');
    if (dto.hasSources) qb.andWhere('a.hasSources = 1');
    if (dto.confidence?.length) {
      const levels = dto.confidence.filter((c) => c !== 'unknown');
      const unknown = dto.confidence.includes('unknown');
      qb.andWhere(
        new Brackets((w) => {
          if (levels.length) {
            w.orWhere('a.confidence IN (:...confidence)', {
              confidence: levels,
            });
          }
          if (unknown) w.orWhere('a.confidence IS NULL');
        }),
      );
    }
    if (dto.editedByHuman) qb.andWhere('a.editedByHuman = 1');
    if (dto.dateFrom) {
      qb.andWhere(`${dateExpr} >= :dateFrom`, { dateFrom: dto.dateFrom });
    }
    if (dto.dateTo) {
      qb.andWhere(`${dateExpr} <= :dateTo`, { dateTo: dto.dateTo });
    }
    // Every word must appear, in any order (case-insensitive collation).
    const words = (dto.q ?? '').split(/\s+/).filter(Boolean).slice(0, 10);
    words.forEach((word, i) =>
      qb.andWhere(`a.searchText LIKE :w${i}`, {
        [`w${i}`]: `%${escapeLike(word)}%`,
      }),
    );
    return qb;
  }

  private static readonly SORTS: Record<string, string> = {
    date: 'COALESCE(a.annotatedAt, a.createdAt)',
    updated: 'a.updatedAt',
    creator: 'a.creatorName',
    project: 'a.projectId',
    status: 'a.status',
    // "Check carefully" first: low, medium, not rated, then high.
    confidence:
      "CASE a.confidence WHEN 'low' THEN 0 WHEN 'medium' THEN 1 WHEN 'high' THEN 3 ELSE 2 END",
  };

  async search(scope: AnnotationSearchScope, dto: AnnotationSearchDto) {
    const qb = this.applySearchFilters(
      this.visibleRows(scope, dto.projectIds),
      dto,
    );
    const total = await qb.getCount();
    const sort = AnnotationService.SORTS[dto.sort ?? 'date'];
    // Confidence reads low first unless asked otherwise; the rest newest first.
    const order =
      (dto.order ?? (dto.sort === 'confidence' ? 'asc' : 'desc')) === 'asc'
        ? 'ASC'
        : 'DESC';
    const rows = await qb
      .addSelect(sort, 'sort_key')
      .orderBy('sort_key', order)
      .addOrderBy('a.id', order)
      .offset(dto.page * dto.pageSize)
      .limit(dto.pageSize)
      .getMany();
    return {
      items: rows.map((row) => {
        const summary = this.toSummary(row);
        return { ...summary, content: withCreatedDate(summary.content, row) };
      }),
      total,
      page: dto.page,
      pageSize: dto.pageSize,
    };
  }

  /** Values offered by the filters, over everything the user can see. */
  async searchFacets(scope: AnnotationSearchScope) {
    const base = () => this.visibleRows(scope);
    const distinct = async (column: string) =>
      (
        await base()
          .select(`DISTINCT a.${column}`, 'value')
          .andWhere(`a.${column} IS NOT NULL`)
          .getRawMany()
      )
        .map((r) => r.value)
        .filter((v) => v !== null && v !== '');

    const [creators, pages, models, tagRows, counts] = await Promise.all([
      distinct('creatorName'),
      distinct('annotationPageId'),
      distinct('model'),
      base()
        .select('DISTINCT a.tags', 'tags')
        .andWhere('a.tags IS NOT NULL')
        .getRawMany(),
      base()
        .select('SUM(a.status = :draft)', 'drafts')
        .addSelect('SUM(a.status = :draft AND a.uncertain = 1)', 'uncertain')
        .addSelect(
          "SUM(a.status = :draft AND a.confidence IN ('low', 'medium'))",
          'checkCarefully',
        )
        .addSelect(
          "SUM(a.status = :draft AND a.confidence = 'high')",
          'confident',
        )
        .setParameter('draft', AnnotationStatus.DRAFT)
        .getRawOne(),
    ]);
    const tags = new Set<string>();
    for (const row of tagRows) {
      const list =
        typeof row.tags === 'string' ? JSON.parse(row.tags) : row.tags;
      if (Array.isArray(list)) list.forEach((t) => tags.add(String(t)));
    }
    const batches = scope.writable.length
      ? await this.batches.find({
          where: { projectId: In(scope.writable) },
          order: { id: 'DESC' },
          take: 200,
        })
      : [];
    const sortText = (values: string[]) =>
      [...values].sort((x, y) => x.localeCompare(y));
    return {
      creators: sortText(creators),
      tags: sortText([...tags]),
      canvases: sortText([...new Set(pages.map(canvasOfPage))]),
      models: sortText(models),
      batches: batches.map((b) => ({
        id: b.id,
        projectId: b.projectId,
        kind: b.kind,
        title: b.title ?? null,
        model: b.model,
        status: b.status,
        createdAt: b.createdAt,
      })),
      drafts: Number(counts?.drafts ?? 0),
      uncertainDrafts: Number(counts?.uncertain ?? 0),
      /** Drafts the assistant rated low or medium. */
      checkCarefullyDrafts: Number(counts?.checkCarefully ?? 0),
      /** Drafts the assistant rated high. */
      confidentDrafts: Number(counts?.confident ?? 0),
    };
  }

  // ─── Shapes returned to clients ───────────────────────────────────────────

  toSummary(row: Annotation) {
    return {
      id: row.annotationId,
      rowId: row.id,
      projectId: row.projectId,
      annotationPageId: row.annotationPageId,
      status: row.status,
      origin: row.origin,
      batchId: row.batchId ?? null,
      model: row.model ?? null,
      editedByHuman: row.editedByHuman,
      hasOriginal: row.originalContent != null,
      createdById: row.createdById ?? null,
      acceptedById: row.acceptedById ?? null,
      /** Name of the person who accepted it, as it was at that time. */
      acceptedBy: row.acceptedByName ?? null,
      acceptedAt: row.acceptedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      uncertain: row.uncertain ?? false,
      hasSources: row.hasSources ?? false,
      confidence: row.confidence ?? null,
      content: toClientAnnotation(row),
    };
  }
}
