import { describe, expect, it } from 'vitest';
import en from './en/translation.json';
import fr from './fr/translation.json';

/** Every key of a translation tree, as "a.b.c" → text. */
const flatten = (
  tree: Record<string, unknown>,
  prefix = '',
  out: Record<string, string> = {},
) => {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') {
      flatten(value as Record<string, unknown>, path, out);
    } else {
      out[path] = String(value);
    }
  }
  return out;
};

/**
 * A key without its plural ending: French and English may split the same
 * string differently ("selected" in one, "selected_one" / "_other" in the
 * other), and i18next finds both.
 */
const base = (key: string) =>
  key.replace(/_(zero|one|two|few|many|other)$/, '');

const variables = (text: string) =>
  [...text.matchAll(/{{\s*([\w.]+)\s*}}/g)].map((m) => m[1]).sort();

const english = flatten(en);
const french = flatten(fr);
const byBase = (strings: Record<string, string>) => {
  const out: Record<string, Set<string>> = {};
  for (const [key, text] of Object.entries(strings)) {
    for (const name of variables(text)) {
      (out[base(key)] ??= new Set()).add(name);
    }
    out[base(key)] ??= new Set();
  }
  return out;
};

describe('translations', () => {
  it('has every English string in French, and the reverse', () => {
    const en = byBase(english);
    const fr = byBase(french);
    expect(
      Object.keys(en).filter((key) => !(key in fr)),
      'missing in French',
    ).toEqual([]);
    expect(
      Object.keys(fr).filter((key) => !(key in en)),
      'missing in English',
    ).toEqual([]);
  });

  it('uses the same {{variables}} in both languages', () => {
    const en = byBase(english);
    const fr = byBase(french);
    // The count may be spelled out in one language ("Accept the draft left").
    const lacking = (a: Set<string>, b: Set<string>) =>
      [...a].filter((name) => !b.has(name) && name !== 'count');
    const differ = Object.keys(en).filter(
      (key) =>
        key in fr &&
        (lacking(en[key], fr[key]).length > 0 ||
          lacking(fr[key], en[key]).length > 0),
    );
    expect(differ).toEqual([]);
  });
});
