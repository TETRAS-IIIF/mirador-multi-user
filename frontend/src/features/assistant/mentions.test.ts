import { describe, expect, it } from 'vitest';
import {
  cleanLabel,
  encodeMessage,
  filterCandidates,
  insertMention,
  type Mention,
  type MentionCandidate,
  mentionQuery,
  mentionToken,
  removeMentionText,
  splitMentions,
  uniqueLabel,
} from './mentions.ts';

const canvas = (
  id: string,
  label: string,
  detail = 'Codex',
): MentionCandidate => ({
  kind: 'canvas',
  id,
  manifestId: 'https://example.org/m.json',
  label,
  detail,
});

describe('mentions', () => {
  it('finds the @query being typed, only after a space or at the start', () => {
    expect(mentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(mentionQuery('see @fol', 8)).toEqual({ start: 4, query: 'fol' });
    expect(mentionQuery('see @folio 12', 13)).toEqual({
      start: 4,
      query: 'folio 12',
    });
    expect(mentionQuery('mail a@b.org', 12)).toBeNull();
    expect(mentionQuery('see @ folio', 11)).toBeNull();
    expect(mentionQuery('see @fol\nio', 11)).toBeNull();
    expect(mentionQuery('no mention', 10)).toBeNull();
    // Caret before the @: nothing.
    expect(mentionQuery('ab @cd', 2)).toBeNull();
  });

  it('filters by every word, accents ignored, a few per kind, in kind order', () => {
    const candidates: MentionCandidate[] = [
      { kind: 'media', id: '1', label: 'Pétroglyphe' },
      ...Array.from({ length: 8 }, (_, i) => canvas(`c${i}`, `f. ${i}`)),
      { kind: 'manifest', id: 'm', label: 'Codex Xolotl' },
    ];
    expect(filterCandidates(candidates, 'petro').map((c) => c.id)).toEqual([
      '1',
    ]);
    const codex = filterCandidates(candidates, 'codex');
    expect(codex.map((c) => c.kind)).toEqual([
      'manifest',
      'canvas',
      'canvas',
      'canvas',
      'canvas',
      'canvas',
    ]);
    expect(filterCandidates(candidates, 'codex f. 3').map((c) => c.id)).toEqual(
      ['c3'],
    );
    // Picked ones are not offered again.
    expect(
      filterCandidates(candidates, 'petro', [
        { kind: 'media', id: '1', label: 'Pétroglyphe' },
      ]),
    ).toEqual([]);
  });

  it('inserts @label at the query and removes it with its chip', () => {
    expect(insertMention('see @fol please', 4, 8, 'folio 12')).toEqual({
      text: 'see @folio 12  please',
      caret: 14,
    });
    expect(removeMentionText('see @folio 12 and that', 'folio 12')).toBe(
      'see and that',
    );
    expect(removeMentionText('nothing', 'folio 12')).toBe('nothing');
  });

  it('gives a picked mention a label not used yet', () => {
    const picked: Mention[] = [
      { kind: 'canvas', id: 'a', label: 'f. 1' },
      { kind: 'canvas', id: 'b', label: 'f. 1 (2)' },
    ];
    expect(
      uniqueLabel({ kind: 'canvas', id: 'c', label: 'f. 1' }, picked),
    ).toBe('f. 1 (3)');
    expect(uniqueLabel({ kind: 'media', id: '1', label: '[x]\ny' }, [])).toBe(
      'x y',
    );
    expect(cleanLabel('a'.repeat(100))).toHaveLength(80);
  });

  it('turns typed labels into tokens and drops mentions deleted from the text', () => {
    const picked: Mention[] = [
      { kind: 'canvas', id: 'https://e.org/c/1', label: 'f. 1' },
      { kind: 'canvas', id: 'https://e.org/c/9', label: 'f. 1 (2)' },
      { kind: 'media', id: '5', label: 'gone' },
    ];
    const { message, mentions } = encodeMessage(
      'compare @f. 1 with @f. 1 (2)',
      picked,
    );
    expect(message).toBe(
      'compare @[f. 1](canvas:https://e.org/c/1) with @[f. 1 (2)](canvas:https://e.org/c/9)',
    );
    expect(mentions.map((m) => m.id)).toEqual([
      'https://e.org/c/1',
      'https://e.org/c/9',
    ]);
    expect(encodeMessage('plain text', picked)).toEqual({
      message: 'plain text',
      mentions: [],
    });
  });

  it('splits a sent message into text and mentions, ids with spaces and parentheses included', () => {
    const format: Mention = {
      kind: 'metadataFormat',
      id: 'Dublin Core (simple)',
      label: 'Dublin Core',
    };
    const token = mentionToken(format);
    expect(token).toBe(
      '@[Dublin Core](metadataFormat:Dublin%20Core%20%28simple%29)',
    );
    expect(splitMentions(`use ${token}, then stop`)).toEqual([
      { type: 'text', text: 'use ' },
      {
        type: 'mention',
        kind: 'metadataFormat',
        id: 'Dublin Core (simple)',
        label: 'Dublin Core',
      },
      { type: 'text', text: ', then stop' },
    ]);
    expect(splitMentions('no token @[x](robot:1)')).toEqual([
      { type: 'text', text: 'no token @[x](robot:1)' },
    ]);
  });

  it('users and groups are mentioned by their MMU id', () => {
    const text = `ask ${mentionToken({ kind: 'user', id: '4', label: 'bob' })} in ${mentionToken({ kind: 'group', id: '20', label: 'Seminar 2027' })}`;
    expect(text).toBe('ask @[bob](user:4) in @[Seminar 2027](group:20)');
    expect(splitMentions(text)).toEqual([
      { type: 'text', text: 'ask ' },
      { type: 'mention', kind: 'user', id: '4', label: 'bob' },
      { type: 'text', text: ' in ' },
      { type: 'mention', kind: 'group', id: '20', label: 'Seminar 2027' },
    ]);
  });
});
