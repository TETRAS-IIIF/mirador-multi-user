import { BadRequestException } from '@nestjs/common';
import {
  deriveSearchFields,
  escapeLike,
  htmlToText,
  pageOfCanvas,
  SEARCH_FIELDS_VERSION,
} from './annotation-search.utils';
import { parseSearchQuery } from './dto/annotation-search.dto';
import { Annotation } from './entities/annotation.entity';

describe('deriveSearchFields', () => {
  const content = {
    id: 'a1',
    motivation: 'commenting',
    creator: 'alice',
    creationDate: '29/11/2026 14:03',
    body: [
      { type: 'TextualBody', value: '<p>A <b>red</b> boat &amp; a sail</p>' },
      { type: 'TextualBody', purpose: 'tagging', value: 'boat' },
      { type: 'TextualBody', purpose: 'tagging', value: 'boat' },
      { type: 'TextualBody', purpose: 'tagging', value: 'sea' },
      { type: 'TextualBody', purpose: 'assessing', value: 'Uncertain: colour' },
    ],
  };

  it('reads text, tags, creator, uncertainty and the editor date', () => {
    const f = deriveSearchFields(content);
    expect(f.tags).toEqual(['boat', 'sea']);
    expect(f.creatorName).toBe('alice');
    expect(f.uncertain).toBe(true);
    expect(f.searchText).toContain('A red boat & a sail');
    expect(f.searchText).toContain('sea');
    expect(f.searchText).toContain('alice');
    expect(f.annotatedAt?.getFullYear()).toBe(2026);
    expect(f.annotatedAt?.getMonth()).toBe(10);
    expect(f.annotatedAt?.getDate()).toBe(29);
    expect(f.searchFieldsVersion).toBe(SEARCH_FIELDS_VERSION);
  });

  it('falls back to `created`, a creator object and a single body', () => {
    const f = deriveSearchFields({
      created: '2026-01-02T03:04:05.000Z',
      creator: { type: 'Person', name: 'bob' },
      body: { type: 'TextualBody', value: 'plain' },
    });
    expect(f.annotatedAt?.toISOString()).toBe('2026-01-02T03:04:05.000Z');
    expect(f.creatorName).toBe('bob');
    expect(f.tags).toEqual([]);
    expect(f.uncertain).toBe(false);
  });

  it('is not uncertain for an empty assessing body', () => {
    const f = deriveSearchFields({
      body: [{ purpose: 'assessing', value: 'Uncertain:  ' }],
    });
    expect(f.uncertain).toBe(false);
  });

  it('tolerates missing or odd content', () => {
    expect(deriveSearchFields(null).searchText).toBe('');
    expect(deriveSearchFields({ body: 'x', creator: 3 }).creatorName).toBe(
      null,
    );
  });

  it('runs on save through the entity hook', () => {
    const row = new Annotation();
    row.content = { body: { purpose: 'tagging', value: 'ship' } };
    row.refreshSearchFields();
    expect(row.tags).toEqual(['ship']);
  });

  it("reads the assistant's confidence, null when absent or unknown", () => {
    expect(deriveSearchFields({ confidence: 'low' }).confidence).toBe('low');
    expect(deriveSearchFields({ confidence: 'medium' }).confidence).toBe(
      'medium',
    );
    expect(deriveSearchFields({ confidence: 'high' }).confidence).toBe('high');
    expect(deriveSearchFields(content).confidence).toBeNull();
    expect(deriveSearchFields({ confidence: 'sure' }).confidence).toBeNull();
    expect(deriveSearchFields({ confidence: 3 }).confidence).toBeNull();
  });

  it('keeps the confidence column in step with the content on every save', () => {
    const row = new Annotation();
    row.content = { confidence: 'low' };
    row.refreshSearchFields();
    expect(row.confidence).toBe('low');
    row.content = { confidence: 'high' };
    row.refreshSearchFields();
    expect(row.confidence).toBe('high');
    row.content = {};
    row.refreshSearchFields();
    expect(row.confidence).toBeNull();
  });
});

describe('hasSources', () => {
  const link = (id: unknown) => ({
    id,
    type: 'Text',
    format: 'text/html',
    purpose: 'linking',
  });

  it('is true for a linking body with an http(s) id', () => {
    expect(
      deriveSearchFields({ body: [{ value: 'x' }, link('https://a.org/p')] })
        .hasSources,
    ).toBe(true);
    expect(deriveSearchFields({ body: link('http://a.org') }).hasSources).toBe(
      true,
    );
  });

  it('is false without one, or for other URLs and purposes', () => {
    expect(deriveSearchFields({ body: [{ value: 'x' }] }).hasSources).toBe(
      false,
    );
    expect(deriveSearchFields({ body: link('javascript:x') }).hasSources).toBe(
      false,
    );
    expect(deriveSearchFields({ body: link(3) }).hasSources).toBe(false);
    expect(
      deriveSearchFields({
        body: { id: 'https://a.org', purpose: 'commenting' },
      }).hasSources,
    ).toBe(false);
    expect(deriveSearchFields(null).hasSources).toBe(false);
  });

  it('does not index source URLs as search text', () => {
    const f = deriveSearchFields({
      body: [
        { value: 'Paris' },
        { ...link('https://wikidata.org'), label: 'W' },
      ],
    });
    expect(f.searchText).toBe('Paris');
  });
});

describe('search helpers', () => {
  it('strips scripts and tags and decodes entities', () => {
    expect(htmlToText('<script>x()</script><p>a&#233;&nbsp;b</p>')).toBe(
      'aé b',
    );
  });

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });

  it('maps a canvas to its page id once', () => {
    expect(pageOfCanvas('c/1')).toBe('c/1/annotationPage');
    expect(pageOfCanvas('c/1/annotationPage')).toBe('c/1/annotationPage');
  });
});

describe('parseSearchQuery', () => {
  it('reads hasSources', () => {
    expect(parseSearchQuery({ hasSources: 'true' }).hasSources).toBe(true);
    expect(parseSearchQuery({}).hasSources).toBeFalsy();
  });

  it('has defaults', () => {
    expect(parseSearchQuery({})).toMatchObject({ page: 0, pageSize: 50 });
  });

  it('reads lists, flags, dates and paging', () => {
    const dto = parseSearchQuery({
      projectId: '1,2',
      tag: ['a', 'b'],
      creator: 'alice',
      batchId: ['3'],
      uncertain: 'true',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      sort: 'creator',
      order: 'asc',
      page: '2',
      pageSize: '25',
      q: '  red boat ',
    });
    expect(dto).toMatchObject({
      projectIds: [1, 2],
      tags: ['a', 'b'],
      creators: ['alice'],
      batchIds: [3],
      uncertain: true,
      sort: 'creator',
      order: 'asc',
      page: 2,
      pageSize: 25,
      q: 'red boat',
    });
    expect(dto.dateFrom?.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(dto.dateTo?.toISOString()).toBe('2026-11-30T23:59:59.999Z');
  });

  it('reads the confidence filter and sort', () => {
    expect(
      parseSearchQuery({ confidence: 'low,unknown', sort: 'confidence' }),
    ).toMatchObject({ confidence: ['low', 'unknown'], sort: 'confidence' });
    expect(parseSearchQuery({ confidence: ['high'] }).confidence).toEqual([
      'high',
    ]);
    expect(parseSearchQuery({}).confidence).toBeUndefined();
  });

  it.each([
    [{ status: 'nope' }],
    [{ origin: 'robot' }],
    [{ projectId: 'x' }],
    [{ pageSize: '1000' }],
    [{ page: '-1' }],
    [{ sort: 'random' }],
    [{ dateFrom: 'yesterday' }],
    [{ confidence: 'sure' }],
  ])('refuses %o', (query) => {
    expect(() => parseSearchQuery(query)).toThrow(BadRequestException);
  });
});
