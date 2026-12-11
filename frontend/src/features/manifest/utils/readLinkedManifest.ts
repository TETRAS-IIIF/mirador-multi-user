import { isIiifManifest, manifestLabel } from './iiifManifest.ts';

/**
 * Reads a manifest at its address. Throws when the address can't be read
 * (unreachable, not public) or isn't a IIIF manifest (Presentation 2 or 3).
 */
export const readManifest = async (path: string): Promise<object> => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP error: ${response.status}`);
  const json = await response.json();
  if (!isIiifManifest(json)) throw new Error('Invalid IIIF manifest structure');
  return json;
};

/** The label of a manifest linked by its address. Throws as `readManifest`. */
export const readLinkedManifest = async (path: string) => ({
  label: manifestLabel(await readManifest(path)),
});
