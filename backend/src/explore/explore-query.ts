import { BadRequestException } from '@nestjs/common';

/**
 * Query parameters of the public `GET /explore` and how the search text is
 * turned into SQL conditions. Pure functions, unit tested.
 */

export const EXPLORE_PAGE_SIZE = 24;
export const EXPLORE_MAX_PAGE = 1000;
export const EXPLORE_MAX_QUERY_LENGTH = 200;
export const EXPLORE_MAX_WORDS = 10;
export const TAG_MAX_LENGTH = 50;

/**
 * Words shorter than this are not in the FULLTEXT index (InnoDB's
 * `innodb_ft_min_token_size` is 3 by default): they are matched with LIKE.
 */
export const FULLTEXT_MIN_WORD_LENGTH = 3;

export interface ExploreQuery {
  page: number;
  /** Boolean-mode FULLTEXT expression (`+word* +other*`), or null. */
  fulltext: string | null;
  /** Short words, each matched with LIKE on the title or description. */
  likes: string[];
  tag: string | null;
}

/** A query value as a single string; an array (`?q=a&q=b`) is refused. */
function single(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${name} must be a single value`);
  }
  return value;
}

/**
 * Splits the search text into words of letters and digits only: every
 * FULLTEXT boolean operator (`+ - < > ( ) ~ * " @`) and every LIKE wildcard
 * (`% _ \`) is dropped, so no word can change the meaning of the query.
 */
export function searchWords(text: string): string[] {
  return text
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, EXPLORE_MAX_WORDS);
}

/** FULLTEXT expression and LIKE words for a search text. */
export function searchConditions(text: string): {
  fulltext: string | null;
  likes: string[];
} {
  const words = searchWords(text);
  const long = words.filter((w) => [...w].length >= FULLTEXT_MIN_WORD_LENGTH);
  const short = words.filter((w) => [...w].length < FULLTEXT_MIN_WORD_LENGTH);
  return {
    fulltext: long.length ? long.map((w) => `+${w}*`).join(' ') : null,
    likes: short,
  };
}

/** Parses and checks `page`, `q` and `tag`; throws 400 on bad input. */
export function parseExploreQuery(
  query: Record<string, unknown>,
): ExploreQuery {
  const rawPage = single(query.page, 'page');
  let page = 1;
  if (rawPage !== undefined && rawPage !== '') {
    if (!/^\d{1,4}$/.test(rawPage) || Number(rawPage) < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    page = Number(rawPage);
    if (page > EXPLORE_MAX_PAGE) {
      throw new BadRequestException(`page must be at most ${EXPLORE_MAX_PAGE}`);
    }
  }

  const q = (single(query.q, 'q') ?? '').trim();
  if (q.length > EXPLORE_MAX_QUERY_LENGTH) {
    throw new BadRequestException(
      `q must be at most ${EXPLORE_MAX_QUERY_LENGTH} characters`,
    );
  }

  const tag = (single(query.tag, 'tag') ?? '').trim();
  if (tag.length > TAG_MAX_LENGTH) {
    throw new BadRequestException(
      `tag must be at most ${TAG_MAX_LENGTH} characters`,
    );
  }

  return { page, ...searchConditions(q), tag: tag || null };
}
