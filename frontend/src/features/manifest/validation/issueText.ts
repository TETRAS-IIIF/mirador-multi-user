import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import type { ManifestIssue } from './manifestValidation.ts';

/** Keys of a JSON Pointer ('' is the whole document). */
export const pointerKeys = (pointer: string): string[] =>
  pointer === ''
    ? []
    : pointer
        .split('/')
        .slice(1)
        .map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));

const isIndex = (key: string | undefined) =>
  key !== undefined && /^\d+$/.test(key);

/**
 * Where an issue is, in plain words: "Canvas 3 › Annotation 1 › target".
 * Canvases, annotation pages and annotations are counted from 1.
 */
export const issueLocation = (t: CanvasListT, pointer: string): string => {
  const keys = pointerKeys(pointer);
  const parts: string[] = [];
  let rest = keys;
  const take = (name: string, level: string) => {
    if (rest[0] === name && isIndex(rest[1])) {
      parts.push(
        t(`manifestIssues.where.${level}`, { index: Number(rest[1]) + 1 }),
      );
      rest = rest.slice(2);
      return true;
    }
    return false;
  };
  // Presentation 2: /sequences/0/canvases/<n>.
  if (rest[0] === 'sequences' && rest[1] === '0' && rest[2] === 'canvases') {
    rest = rest.slice(2);
    take('canvases', 'canvas');
  } else if (take('items', 'canvas') && take('items', 'page')) {
    take('items', 'annotation');
  }
  if (parts.length === 0) parts.push(t('manifestIssues.where.manifest'));
  if (rest.length) parts.push(rest.join('.'));
  return parts.join(' › ');
};

/** The issue in the user's language; the server's English when unknown. */
export const issueText = (t: CanvasListT, issue: ManifestIssue): string =>
  t(`manifestIssues.codes.${issue.code}`, {
    ...(issue.params ?? {}),
    // `other` is the place of the first item with the same id.
    ...(typeof issue.params?.other === 'string'
      ? { other: issueLocation(t, issue.params.other) }
      : {}),
    defaultValue: issue.message,
  });
