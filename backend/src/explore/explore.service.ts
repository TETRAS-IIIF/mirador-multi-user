import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotModeration } from '../BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { EXPLORE_PAGE_SIZE, ExploreQuery } from './explore-query';

/** A published snapshot as shown on the Explore page. */
export interface ExploreCard {
  hash: string;
  title: string;
  description: string | null;
  authorName: string | null;
  tags: string[];
  period: string | null;
  institution: string | null;
  rights: string | null;
  publishedAt: Date | null;
  /** Backend path of the thumbnail (public route, served from the database). */
  thumbnailUrl: string;
}

export interface ExplorePage {
  items: ExploreCard[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * The public listing of Explore: snapshots their owner listed and admins
 * left `ok`, newest first. Reads only `snapshot` columns: never
 * `snapshot_content` (see spec §5).
 */
@Injectable()
export class ExploreService {
  constructor(
    @InjectRepository(Snapshot)
    private readonly snapshotRepository: Repository<Snapshot>,
  ) {}

  async list(query: ExploreQuery): Promise<ExplorePage> {
    const qb = this.snapshotRepository
      .createQueryBuilder('s')
      .select([
        's.id',
        's.hash',
        's.title',
        's.description',
        's.authorName',
        's.tags',
        's.period',
        's.institution',
        's.rights',
        's.publishedAt',
        's.updated_at',
      ])
      .where('s.listed = :listed', { listed: true })
      .andWhere('s.moderation = :ok', { ok: SnapshotModeration.OK });

    if (query.fulltext) {
      qb.andWhere(
        'MATCH(s.title, s.description) AGAINST (:fulltext IN BOOLEAN MODE)',
        { fulltext: query.fulltext },
      );
    }
    // Words are letters and digits only (searchWords): no LIKE wildcard.
    query.likes.forEach((word, i) => {
      qb.andWhere(`(s.title LIKE :like${i} OR s.description LIKE :like${i})`, {
        [`like${i}`]: `%${word}%`,
      });
    });
    if (query.tag) {
      qb.andWhere('JSON_CONTAINS(s.tags, JSON_QUOTE(:tag))', {
        tag: query.tag,
      });
    }

    const [rows, total] = await qb
      .orderBy('s.publishedAt', 'DESC')
      .addOrderBy('s.id', 'DESC')
      .skip((query.page - 1) * EXPLORE_PAGE_SIZE)
      .take(EXPLORE_PAGE_SIZE)
      .getManyAndCount();

    return {
      items: rows.map(toCard),
      total,
      page: query.page,
      pageSize: EXPLORE_PAGE_SIZE,
    };
  }
}

export function thumbnailPath(snapshot: Pick<Snapshot, 'hash' | 'updated_at'>) {
  // The version makes browsers and caches fetch a replaced thumbnail at once.
  const version = snapshot.updated_at
    ? new Date(snapshot.updated_at).getTime()
    : 0;
  return `/snapshots/${encodeURIComponent(snapshot.hash)}/thumbnail?v=${version}`;
}

function toCard(s: Snapshot): ExploreCard {
  return {
    hash: s.hash,
    title: s.title,
    description: s.description,
    authorName: s.authorName,
    tags: Array.isArray(s.tags) ? s.tags : [],
    period: s.period,
    institution: s.institution,
    rights: s.rights,
    publishedAt: s.publishedAt,
    thumbnailUrl: thumbnailPath(s),
  };
}
