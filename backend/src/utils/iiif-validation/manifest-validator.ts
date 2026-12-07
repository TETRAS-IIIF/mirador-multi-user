/**
 * Structural check of IIIF Presentation manifests, as Mirador reads them.
 *
 * Hand-written rather than the official JSON Schema: schema errors are
 * hard to read ("must match exactly one schema in oneOf", deep paths into
 * every branch), the schema only covers Presentation 3, and the frontend
 * needs stable codes it can translate. This checks what the specification
 * requires and what breaks the viewer; it is not a full conformance test.
 *
 * - Presentation 3 is checked in depth: manifest, canvases, their
 *   dimensions, annotation pages and painting annotations.
 * - Presentation 2 (manifests uploaded before MMU created Presentation 3
 *   ones, or from other tools) is tolerated: only what Mirador cannot do
 *   without is checked (`@id`, `@type`, `sequences`, canvases).
 *
 * Errors are what the specification requires (MUST) or what stops Mirador
 * from showing the manifest; warnings are recommendations (SHOULD) and
 * mistakes Mirador works around.
 */

export type ManifestIssueSeverity = 'error' | 'warning';

export interface ManifestIssue {
  severity: ManifestIssueSeverity;
  /** Stable identifier, for translations. */
  code: ManifestIssueCode;
  /** JSON Pointer of the value at fault (RFC 6901): '' is the manifest. */
  path: string;
  /** English explanation. */
  message: string;
  /** Values quoted in the message (expected type, name of the field...). */
  params?: Record<string, string | number>;
}

export type ManifestIssueCode =
  | 'invalid-json'
  | 'not-an-object'
  | 'not-an-array'
  | 'missing-context'
  | 'unknown-context'
  | 'missing-id'
  | 'invalid-id'
  | 'id-not-http'
  | 'duplicate-id'
  | 'wrong-type'
  | 'missing-label'
  | 'invalid-label'
  | 'missing-items'
  | 'empty-items'
  | 'missing-dimensions'
  | 'incomplete-dimensions'
  | 'invalid-dimension'
  | 'invalid-duration'
  | 'missing-body'
  | 'missing-target'
  | 'target-mismatch'
  | 'too-many-issues';

export interface ManifestValidation {
  /** No error (warnings allowed). */
  valid: boolean;
  /** Presentation API version the checks followed. */
  version: 2 | 3;
  issues: ManifestIssue[];
}

/** Past this, the list stops: one more warning says it was cut. */
export const MAX_ISSUES = 200;

const P2_CONTEXT = 'http://iiif.io/api/presentation/2/context.json';
const P3_CONTEXT = 'http://iiif.io/api/presentation/3/context.json';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Appends a key or index to a JSON Pointer. */
const at = (path: string, key: string | number) =>
  `${path}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;

/** Readable place of a JSON Pointer, for messages ("the manifest", "canvas 3"). */
function where(path: string): string {
  if (path === '') return 'the manifest';
  const canvas = path.match(/^\/(?:items|sequences\/\d+\/canvases)\/(\d+)/);
  if (!canvas) return `"${path}"`;
  const name = `canvas ${Number(canvas[1]) + 1}`;
  const rest = path.slice(canvas[0].length);
  return rest ? `${name} ("${rest.slice(1)}")` : name;
}

const contexts = (json: Json): string[] => {
  const context = json['@context'];
  const list = Array.isArray(context) ? context : [context];
  return list
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.replace(/^https:/, 'http:'));
};

/** Version a manifest declares; 3 when it says nothing clear. */
export function presentationVersion(json: unknown): 2 | 3 {
  if (!isObject(json)) return 3;
  const list = contexts(json);
  if (list.includes(P3_CONTEXT)) return 3;
  if (list.includes(P2_CONTEXT)) return 2;
  if (json['@type'] === 'sc:Manifest' && json.type === undefined) return 2;
  return 3;
}

class Collector {
  readonly issues: ManifestIssue[] = [];
  private cut = false;

  add(
    severity: ManifestIssueSeverity,
    code: ManifestIssueCode,
    path: string,
    message: string,
    params?: Record<string, string | number>,
  ) {
    if (this.cut) return;
    if (this.issues.length >= MAX_ISSUES) {
      this.cut = true;
      this.issues.push({
        severity: 'warning',
        code: 'too-many-issues',
        path: '',
        message: `More than ${MAX_ISSUES} problems: only the first ${MAX_ISSUES} are listed.`,
        params: { max: MAX_ISSUES },
      });
      return;
    }
    this.issues.push({
      severity,
      code,
      path,
      message,
      ...(params ? { params } : {}),
    });
  }

  error(
    code: ManifestIssueCode,
    path: string,
    message: string,
    params?: Record<string, string | number>,
  ) {
    this.add('error', code, path, message, params);
  }

  warning(
    code: ManifestIssueCode,
    path: string,
    message: string,
    params?: Record<string, string | number>,
  ) {
    this.add('warning', code, path, message, params);
  }
}

/** `id` (or `@id`): present, a string, an http(s) URI. True when usable. */
function checkId(
  out: Collector,
  json: Json,
  path: string,
  key: 'id' | '@id',
  severity: ManifestIssueSeverity,
): boolean {
  const id = json[key];
  if (id === undefined || id === null || id === '') {
    out.add(
      severity,
      'missing-id',
      at(path, key),
      `${capitalize(where(path))} has no "${key}".`,
      { field: key },
    );
    return false;
  }
  if (typeof id !== 'string') {
    out.add(
      severity,
      'invalid-id',
      at(path, key),
      `The "${key}" of ${where(path)} must be a string (a URI).`,
      { field: key },
    );
    return false;
  }
  if (!/^https?:\/\/\S+$/i.test(id)) {
    out.warning(
      'id-not-http',
      at(path, key),
      `The "${key}" of ${where(path)} should be an http(s) URI.`,
      { field: key },
    );
  }
  return true;
}

function checkType(
  out: Collector,
  json: Json,
  path: string,
  key: 'type' | '@type',
  expected: string,
  severity: ManifestIssueSeverity = 'error',
) {
  const type = json[key];
  if (type === expected) return;
  out.add(
    severity,
    'wrong-type',
    at(path, key),
    type === undefined
      ? `${capitalize(where(path))} has no "${key}": it should be "${expected}".`
      : `The "${key}" of ${where(path)} is ${JSON.stringify(type)}: it should be "${expected}".`,
    { field: key, expected },
  );
}

/** Presentation 3 language map: { "en": ["..."] }. */
function isLanguageMap(value: unknown): boolean {
  return (
    isObject(value) &&
    Object.keys(value).length > 0 &&
    Object.values(value).every(
      (texts) =>
        Array.isArray(texts) && texts.every((t) => typeof t === 'string'),
    )
  );
}

function checkLabel(
  out: Collector,
  json: Json,
  path: string,
  missing: ManifestIssueSeverity,
) {
  const label = json.label;
  if (label === undefined || label === null || label === '') {
    out.add(
      missing,
      'missing-label',
      at(path, 'label'),
      `${capitalize(where(path))} has no "label".`,
    );
    return;
  }
  if (!isLanguageMap(label)) {
    out.warning(
      'invalid-label',
      at(path, 'label'),
      `The "label" of ${where(path)} should be a language map, e.g. { "en": ["Title"] }.`,
    );
  }
}

/** Array check: an error when it is something else. */
function arrayAt(
  out: Collector,
  json: Json,
  path: string,
  key: string,
  severity: ManifestIssueSeverity = 'error',
): unknown[] | null {
  const value = json[key];
  if (value === undefined) return null;
  if (!Array.isArray(value)) {
    out.add(
      severity,
      'not-an-array',
      at(path, key),
      `The "${key}" of ${where(path)} must be a list.`,
      { field: key },
    );
    return null;
  }
  return value;
}

const isPositiveInteger = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** Canvas size: height and width together, positive integers; or a duration. */
function checkDimensions(out: Collector, canvas: Json, path: string) {
  const hasWidth = canvas.width !== undefined;
  const hasHeight = canvas.height !== undefined;
  const hasDuration = canvas.duration !== undefined;
  if (!hasWidth && !hasHeight && !hasDuration) {
    out.error(
      'missing-dimensions',
      path,
      `${capitalize(where(path))} has no size: give "width" and "height" (images) or "duration" (audio).`,
    );
  } else if (hasWidth !== hasHeight) {
    const missing = hasWidth ? 'height' : 'width';
    out.error(
      'incomplete-dimensions',
      at(path, missing),
      `${capitalize(where(path))} has a "${hasWidth ? 'width' : 'height'}" but no "${missing}".`,
      { field: missing },
    );
  }
  for (const key of ['width', 'height'] as const) {
    if (canvas[key] !== undefined && !isPositiveInteger(canvas[key])) {
      out.error(
        'invalid-dimension',
        at(path, key),
        `The "${key}" of ${where(path)} must be a positive whole number.`,
        { field: key },
      );
    }
  }
  if (
    hasDuration &&
    !(
      typeof canvas.duration === 'number' &&
      Number.isFinite(canvas.duration) &&
      canvas.duration > 0
    )
  ) {
    out.error(
      'invalid-duration',
      at(path, 'duration'),
      `The "duration" of ${where(path)} must be a positive number of seconds.`,
    );
  }
}

/** Id of a target: a string, or a SpecificResource's `source`. */
function targetId(target: unknown): string | null {
  if (typeof target === 'string') return target;
  if (!isObject(target)) return null;
  if (typeof target.id === 'string') return target.id;
  if (typeof target.source === 'string') return target.source;
  if (isObject(target.source) && typeof target.source.id === 'string') {
    return target.source.id;
  }
  return null;
}

function checkPainting(
  out: Collector,
  annotation: Json,
  path: string,
  canvasId: string | null,
) {
  checkType(out, annotation, path, 'type', 'Annotation');
  checkId(out, annotation, path, 'id', 'warning');
  if (annotation.body === undefined || annotation.body === null) {
    out.warning(
      'missing-body',
      at(path, 'body'),
      `${capitalize(where(path))} has no "body": nothing will be shown.`,
    );
  }
  if (annotation.target === undefined || annotation.target === null) {
    out.warning(
      'missing-target',
      at(path, 'target'),
      `${capitalize(where(path))} has no "target".`,
    );
    return;
  }
  const target = targetId(annotation.target);
  if (canvasId && target && target.split('#')[0] !== canvasId) {
    out.warning(
      'target-mismatch',
      at(path, 'target'),
      `${capitalize(where(path))} targets "${target}", not its canvas "${canvasId}".`,
      { target, canvas: canvasId },
    );
  }
}

function checkCanvas3(
  out: Collector,
  canvas: unknown,
  path: string,
  seen: Map<string, string>,
) {
  if (!isObject(canvas)) {
    out.error(
      'not-an-object',
      path,
      `${capitalize(where(path))} must be an object.`,
    );
    return;
  }
  checkType(out, canvas, path, 'type', 'Canvas');
  const hasId = checkId(out, canvas, path, 'id', 'error');
  const canvasId = hasId ? (canvas.id as string) : null;
  if (canvasId) {
    const first = seen.get(canvasId);
    if (first !== undefined) {
      out.warning(
        'duplicate-id',
        at(path, 'id'),
        `${capitalize(where(path))} has the same "id" as ${where(first)}: Mirador cannot tell them apart.`,
        { other: first },
      );
    } else {
      seen.set(canvasId, path);
    }
  }
  checkLabel(out, canvas, path, 'warning');
  checkDimensions(out, canvas, path);

  const pages = arrayAt(out, canvas, path, 'items');
  if (canvas.items === undefined || (pages && pages.length === 0)) {
    out.warning(
      'empty-items',
      at(path, 'items'),
      `${capitalize(where(path))} has no content (no annotation page in "items").`,
    );
  }
  pages?.forEach((page, p) => {
    const pagePath = at(at(path, 'items'), p);
    if (!isObject(page)) {
      out.error(
        'not-an-object',
        pagePath,
        `${capitalize(where(pagePath))} must be an object.`,
      );
      return;
    }
    checkType(out, page, pagePath, 'type', 'AnnotationPage');
    checkId(out, page, pagePath, 'id', 'warning');
    const annotations = arrayAt(out, page, pagePath, 'items');
    annotations?.forEach((annotation, a) => {
      const annotationPath = at(at(pagePath, 'items'), a);
      if (!isObject(annotation)) {
        out.error(
          'not-an-object',
          annotationPath,
          `${capitalize(where(annotationPath))} must be an object.`,
        );
        return;
      }
      checkPainting(out, annotation, annotationPath, canvasId);
    });
  });
}

function checkManifest3(out: Collector, json: Json) {
  const list = contexts(json);
  if (json['@context'] === undefined) {
    out.error(
      'missing-context',
      '/@context',
      `The manifest has no "@context": it should be "${P3_CONTEXT}".`,
      { expected: P3_CONTEXT },
    );
  } else if (!list.includes(P3_CONTEXT)) {
    out.warning(
      'unknown-context',
      '/@context',
      `The "@context" does not include "${P3_CONTEXT}": checked as a Presentation 3 manifest.`,
      { expected: P3_CONTEXT },
    );
  }
  checkId(out, json, '', 'id', 'error');
  checkType(out, json, '', 'type', 'Manifest');
  checkLabel(out, json, '', 'error');
  if (json.thumbnail !== undefined)
    arrayAt(out, json, '', 'thumbnail', 'warning');
  if (json.metadata !== undefined)
    arrayAt(out, json, '', 'metadata', 'warning');

  if (json.items === undefined) {
    out.error(
      'missing-items',
      '/items',
      'The manifest has no "items" (the list of canvases).',
    );
    return;
  }
  const canvases = arrayAt(out, json, '', 'items');
  if (!canvases) return;
  if (canvases.length === 0) {
    out.warning(
      'empty-items',
      '/items',
      'The manifest has no canvas: nothing will be shown.',
    );
  }
  const seen = new Map<string, string>();
  canvases.forEach((canvas, index) =>
    checkCanvas3(out, canvas, at('/items', index), seen),
  );
}

/** Presentation 2: only what Mirador cannot do without. */
function checkManifest2(out: Collector, json: Json) {
  checkId(out, json, '', '@id', 'error');
  checkType(out, json, '', '@type', 'sc:Manifest');
  if (json.label === undefined || json.label === null || json.label === '') {
    out.warning('missing-label', '/label', 'The manifest has no "label".');
  }
  if (json.sequences === undefined) {
    out.error(
      'missing-items',
      '/sequences',
      'The manifest has no "sequences" (the list of canvases).',
    );
    return;
  }
  const sequences = arrayAt(out, json, '', 'sequences');
  if (!sequences) return;
  const sequence = sequences[0];
  if (!isObject(sequence)) {
    out.error(
      sequence === undefined ? 'missing-items' : 'not-an-object',
      '/sequences/0',
      'The manifest has no sequence with canvases.',
    );
    return;
  }
  const canvases = arrayAt(out, sequence, '/sequences/0', 'canvases');
  if (!canvases) {
    if (sequence.canvases === undefined) {
      out.error(
        'missing-items',
        '/sequences/0/canvases',
        'The first sequence has no "canvases".',
      );
    }
    return;
  }
  if (canvases.length === 0) {
    out.warning(
      'empty-items',
      '/sequences/0/canvases',
      'The manifest has no canvas: nothing will be shown.',
    );
  }
  const seen = new Map<string, string>();
  canvases.forEach((canvas, index) => {
    const path = at('/sequences/0/canvases', index);
    if (!isObject(canvas)) {
      out.error(
        'not-an-object',
        path,
        `${capitalize(where(path))} must be an object.`,
      );
      return;
    }
    if (checkId(out, canvas, path, '@id', 'error')) {
      const id = canvas['@id'] as string;
      const first = seen.get(id);
      if (first !== undefined) {
        out.warning(
          'duplicate-id',
          at(path, '@id'),
          `${capitalize(where(path))} has the same "@id" as ${where(first)}: Mirador cannot tell them apart.`,
          { other: first },
        );
      } else {
        seen.set(id, path);
      }
    }
    for (const key of ['width', 'height'] as const) {
      if (!isPositiveInteger(canvas[key])) {
        out.warning(
          canvas[key] === undefined
            ? 'incomplete-dimensions'
            : 'invalid-dimension',
          at(path, key),
          `The "${key}" of ${where(path)} should be a positive whole number.`,
          { field: key },
        );
      }
    }
  });
}

/** Checks a manifest; never throws. */
export function validateManifest(json: unknown): ManifestValidation {
  const out = new Collector();
  const version = presentationVersion(json);
  if (!isObject(json)) {
    out.error('not-an-object', '', 'A IIIF manifest must be a JSON object.');
  } else if (version === 2) {
    checkManifest2(out, json);
  } else {
    checkManifest3(out, json);
  }
  return {
    valid: !out.issues.some((issue) => issue.severity === 'error'),
    version,
    issues: out.issues,
  };
}

/** Checks the text of a manifest file: invalid JSON is an error. */
export function validateManifestText(text: string): ManifestValidation {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return {
      valid: false,
      version: 3,
      issues: [
        {
          severity: 'error',
          code: 'invalid-json',
          path: '',
          message: `The file is not valid JSON: ${(error as Error).message}`,
        },
      ],
    };
  }
  return validateManifest(json);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
