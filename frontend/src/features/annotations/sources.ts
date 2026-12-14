export interface AnnotationSource {
  url: string;
  title: string | null;
}

type Body = { purpose?: unknown; id?: unknown; label?: unknown };

/** The URL when it is a plain http(s) address, else null. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

/** Hostname of a web address, without `www.`; the address if it has none. */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

/** Title of a source, else its hostname. */
export const sourceLabel = (source: AnnotationSource) =>
  source.title || hostnameOf(source.url);

/**
 * Web pages an annotation cites (its W3C `linking` bodies, as the assistant
 * writes them for its sources). Only http(s) URLs, each once, in order.
 */
export function sources(
  annotation: Record<string, unknown>,
): AnnotationSource[] {
  const body = annotation.body as Body | Body[] | undefined;
  const bodies = Array.isArray(body) ? body : body ? [body] : [];
  const seen = new Set<string>();
  const out: AnnotationSource[] = [];
  for (const b of bodies) {
    if (!b || typeof b !== 'object' || b.purpose !== 'linking') continue;
    const url = webUrl(b.id);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title =
      typeof b.label === 'string' && b.label.trim() ? b.label.trim() : null;
    out.push({ url, title });
  }
  return out;
}
