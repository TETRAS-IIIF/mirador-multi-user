import { isIiifManifest, manifestLabel } from './iiifManifest.ts';

/**
 * Reads a manifest linked by its address and returns its label. Throws when
 * the address can't be read (unreachable, not public) or isn't a IIIF
 * manifest (Presentation 2 or 3).
 */
export const readLinkedManifest = async (path: string) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP error: ${response.status}`);
  const json = await response.json();
  if (!isIiifManifest(json)) throw new Error('Invalid IIIF manifest structure');
  return { label: manifestLabel(json) };
};
