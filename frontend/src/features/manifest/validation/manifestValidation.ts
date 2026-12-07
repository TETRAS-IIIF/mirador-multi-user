import storage from '../../../utils/storage.ts';
import type { IIIFCanvases } from '../component/ManifestCreationForm.tsx';

/**
 * IIIF check of manifests by MMU (`POST /link-manifest-group/manifest/validate`),
 * and the 400 answers of the saves refused by it (MANIFEST_VALIDATION=reject).
 */

export type ManifestIssueSeverity = 'error' | 'warning';

export interface ManifestIssue {
  severity: ManifestIssueSeverity;
  /** Stable identifier, translated by `manifestIssues.<code>`. */
  code: string;
  /** JSON Pointer of the value at fault: '' is the manifest. */
  path: string;
  /** English explanation, shown when the code is unknown. */
  message: string;
  params?: Record<string, string | number>;
}

export interface ManifestValidation {
  /** No error (warnings allowed). */
  valid: boolean;
  version: 2 | 3;
  issues: ManifestIssue[];
}

const isValidation = (value: unknown): value is ManifestValidation =>
  !!value &&
  typeof value === 'object' &&
  Array.isArray((value as ManifestValidation).issues);

/**
 * A save refused by MMU. `validation` is set when the manifest is not valid
 * IIIF (MANIFEST_VALIDATION=reject); `message` is the server's message.
 */
export class ManifestSaveError extends Error {
  readonly status: number;
  readonly validation?: ManifestValidation;
  /** The server gave a message (not only the status). */
  readonly fromServer: boolean;

  constructor(
    message: string,
    status: number,
    validation?: ManifestValidation,
    fromServer = false,
  ) {
    super(message);
    this.name = 'ManifestSaveError';
    this.status = status;
    this.validation = validation;
    this.fromServer = fromServer;
  }
}

/** The error of a failed answer, with the server's message and issues. */
export const manifestSaveError = async (
  response: Response,
  fallback: string,
): Promise<ManifestSaveError> => {
  const body = await response.json().catch(() => null);
  const raw = body?.message;
  const message = Array.isArray(raw) ? raw.join(' ') : raw;
  const validation = isValidation(body?.validation)
    ? body.validation
    : undefined;
  return typeof message === 'string' && message
    ? new ManifestSaveError(message, response.status, validation, true)
    : new ManifestSaveError(
        `${fallback} (${response.status})`,
        response.status,
        validation,
      );
};

const post = (path: string, body: unknown, signal?: AbortSignal) =>
  fetch(`${import.meta.env.VITE_BACKEND_URL}/link-manifest-group${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${storage.getToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  });

/** Checks a manifest; nothing is saved. */
export const validateManifest = async (
  json: unknown,
  signal?: AbortSignal,
): Promise<ManifestValidation> => {
  const response = await post('/manifest/validate', { json }, signal);
  if (!response.ok) {
    throw await manifestSaveError(response, 'Manifest check failed');
  }
  return response.json();
};

export interface CreationPreview {
  /** The IIIF JSON the creation would write. */
  manifest: Record<string, unknown>;
  validation: ManifestValidation;
}

/** What the creation wizard sends, as for the creation itself. */
export interface CreationInput {
  manifestThumbnail: string;
  title: string;
  canvases: IIIFCanvases[];
}

/** Builds the manifest the creation would write; nothing is saved. */
export const previewManifestCreation = async (
  { manifestThumbnail, title, canvases }: CreationInput,
  signal?: AbortSignal,
): Promise<CreationPreview> => {
  const response = await post(
    '/manifest/creation/preview',
    { manifestMedias: canvases, title, manifestThumbnail },
    signal,
  );
  if (!response.ok) {
    throw await manifestSaveError(response, 'Manifest preview failed');
  }
  return response.json();
};
