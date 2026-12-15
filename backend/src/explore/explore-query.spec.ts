import { BadRequestException } from '@nestjs/common';
import {
  EXPLORE_MAX_WORDS,
  parseExploreQuery,
  searchConditions,
  searchWords,
} from './explore-query';

describe('Explore query', () => {
  it('defaults to the first page, no search, no tag', () => {
    expect(parseExploreQuery({})).toEqual({
      page: 1,
      fulltext: null,
      likes: [],
      tag: null,
    });
  });

  it('turns long words into required FULLTEXT prefixes and short ones into LIKE', () => {
    expect(searchConditions('Codex Xolotl de')).toEqual({
      fulltext: '+Codex* +Xolotl*',
      likes: ['de'],
    });
  });

  it('drops every boolean-mode operator and LIKE wildcard', () => {
    expect(searchWords('+a -b "c" (d) ~e* <f> @g %h_ \\i')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
      'h',
      'i',
    ]);
    expect(searchConditions('"); DROP TABLE snapshot; --')).toEqual({
      fulltext: '+DROP* +TABLE* +snapshot*',
      likes: [],
    });
  });

  it('keeps accented letters and other scripts', () => {
    expect(searchWords('Códice, 漢字 Ñu')).toEqual(['Códice', '漢字', 'Ñu']);
  });

  it(`keeps at most ${EXPLORE_MAX_WORDS} words`, () => {
    expect(searchWords('w '.repeat(50))).toHaveLength(EXPLORE_MAX_WORDS);
  });

  it.each([
    [{ page: ['1', '2'] }],
    [{ q: ['a', 'b'] }],
    [{ tag: { x: 1 } }],
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ page: 'abc' }],
    [{ page: '1001' }],
    [{ q: 'x'.repeat(201) }],
    [{ tag: 't'.repeat(51) }],
  ])('refuses %p with 400', (query) => {
    expect(() => parseExploreQuery(query)).toThrow(BadRequestException);
  });

  it('reads page, q and tag', () => {
    expect(
      parseExploreQuery({ page: '3', q: ' maps ', tag: ' history ' }),
    ).toEqual({ page: 3, fulltext: '+maps*', likes: [], tag: 'history' });
  });
});
