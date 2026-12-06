/* eslint-disable @typescript-eslint/no-explicit-any -- IIIF JSON from other sites is untyped */

/**
 * A IIIF manifest, Presentation 2 or 3: a JSON-LD context, an id, and the
 * manifest type ("sc:Manifest" in 2, "Manifest" in 3).
 */
export function isIiifManifest(json: any): boolean {
  if (!json || typeof json !== 'object' || !json['@context']) return false;
  const v3 = json.type === 'Manifest' && typeof json.id === 'string';
  const v2 = json['@type'] === 'sc:Manifest' && typeof json['@id'] === 'string';
  return v3 || v2;
}

/** A label value: a string, a v2 {"@value"} object, or a list of them. */
function firstText(value: any): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
    return undefined;
  }
  if (value && typeof value === 'object' && '@value' in value) {
    return firstText(value['@value']);
  }
  return undefined;
}

/**
 * The manifest's label: v2 (a string, "@value" objects, or a list of them)
 * or v3 (a language map: English first, then "none", then any language).
 */
export function manifestLabel(json: any): string | undefined {
  const label = json?.label;
  if (label && typeof label === 'object' && !Array.isArray(label)) {
    if (!('@value' in label)) {
      for (const lang of ['en', 'none', ...Object.keys(label)]) {
        const text = firstText(label[lang]);
        if (text) return text;
      }
      return undefined;
    }
  }
  return firstText(label);
}
