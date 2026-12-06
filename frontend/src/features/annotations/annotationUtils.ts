import dayjs from 'dayjs';
import JSZip from 'jszip';

export const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getAnnotationPageId = (anno: any): string | null => {
  const target = Array.isArray(anno.target) ? anno.target[0] : anno.target;

  let canvasUri: string | null = null;

  if (typeof target === 'string') {
    canvasUri = target.split('#')[0];
  } else if (typeof target === 'object' && target !== null) {
    const source = target.source ?? target.id ?? target['@id'];
    canvasUri = source ? source.split('#')[0] : null;
  }

  if (!canvasUri) return null;

  return `${canvasUri}/annotationPage`;
};

interface DatedAnnotation {
  creationDate?: string;
  created?: string;
}

/**
 * Reads the annotation editor's `creationDate`, written with the browser's
 * locale in short style: day first (`29/11/2026 14:03`, `29/11/2026, 14:03`)
 * is assumed, as in the rest of MMU.
 */
const parseEditorDate = (value: string): number | null => {
  const match = value.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/,
  );
  if (!match) return null;
  const [, day, month, year, hours = '0', minutes = '0'] = match;
  const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
  const time = new Date(
    fullYear,
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
  ).getTime();
  return Number.isNaN(time) ? null : time;
};

/**
 * When the annotation was created, in ms: the annotation editor's
 * `creationDate`, else the W3C `created` date (set by MMU's backend for
 * annotations saved by the assistant or another editor). `null` if neither.
 */
export const getAnnotationTimestamp = (
  anno: DatedAnnotation,
): number | null => {
  if (anno.creationDate) {
    const time = parseEditorDate(anno.creationDate);
    if (time !== null) return time;
  }
  if (anno.created) {
    const time = Date.parse(anno.created);
    if (!Number.isNaN(time)) return time;
  }
  return null;
};

/** Creation date shown to the user, in the editor's short style; '' if none. */
export const formatAnnotationDate = (anno: DatedAnnotation): string => {
  if (anno.creationDate) return anno.creationDate;
  const time = getAnnotationTimestamp(anno);
  if (time === null) return '';
  return new Date(time).toLocaleString([navigator.language], {
    dateStyle: 'short',
    timeStyle: 'short',
  });
};

/** The day only, for the narrow date column (time in its tooltip). */
export const formatAnnotationShortDate = (anno: DatedAnnotation): string => {
  if (anno.creationDate) return anno.creationDate.split(/[ ,]/)[0];
  const time = getAnnotationTimestamp(anno);
  if (time === null) return '';
  return new Date(time).toLocaleDateString([navigator.language], {
    dateStyle: 'short',
  });
};

export const getAnnotationId = (anno: any, index: number): string =>
  anno.id ? String(anno.id) : String(index);

export const getCanvasIdFromTarget = (target: any): string | undefined => {
  return typeof target === 'string'
    ? target.split('#')[0]
    : target?.source?.split('#')[0];
};

export const highlightHTML = (
  htmlContent: string,
  highlight: string,
): string => {
  if (!highlight.trim()) return htmlContent;
  const regex = new RegExp(`(?![^<]*>)(${escapeRegExp(highlight)})`, 'gi');
  return htmlContent.replace(
    regex,
    '<mark style="background-color: #fff59d; padding: 0;">$1</mark>',
  );
};

export const downloadAnnotationsAsZip = async (
  annotations: any[],
): Promise<void> => {
  const zip = new JSZip();

  annotations.forEach((anno, i) => {
    const filename = `annotation_${i + 1}.json`;
    zip.file(filename, JSON.stringify(anno, null, 2));
  });

  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = `annotations_${dayjs().format('YYYY-MM-DD')}.zip`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 150);
};

/**
 * The W3C annotation of a table row, without the fields the page adds
 * (project, row status…), as it is edited and saved.
 */
export const toContent = (anno: Record<string, any>): Record<string, any> => {
  const content: Record<string, any> = {};
  for (const [key, value] of Object.entries(anno)) {
    if (['projectId', 'projectName', 'mmu'].includes(key)) continue;
    if (key.startsWith('mmu:')) continue;
    content[key] = value;
  }
  return content;
};

/** Canvas an annotation targets (string target, `source`, or `id`). */
export const getAnnotationCanvasId = (anno: {
  target?: any;
  canvasId?: string;
}): string | undefined => {
  const target = Array.isArray(anno.target) ? anno.target[0] : anno.target;
  if (!target) return anno.canvasId;
  if (typeof target === 'string') return target.split('#')[0];
  if (target.source) {
    const source =
      typeof target.source === 'string' ? target.source : target.source.id;
    return source?.split('#')[0];
  }
  if (target.id) return String(target.id).split('#')[0];
  return anno.canvasId;
};
