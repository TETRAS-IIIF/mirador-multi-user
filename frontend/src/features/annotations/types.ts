/** An annotation as the annotations page shows it. */

export type AnnotationStatus = 'draft' | 'published';
export type AnnotationOrigin = 'human' | 'ai';

/** Server fields of an annotation row: status, origin, agent run… */
export interface AnnotationMeta {
  rowId: number;
  annotationPageId: string;
  status: AnnotationStatus;
  origin: AnnotationOrigin;
  batchId: number | null;
  model: string | null;
  editedByHuman: boolean;
  /** The assistant's version is kept (a person changed it). */
  hasOriginal: boolean;
  uncertain: boolean;
  /** It cites web pages (`linking` bodies). */
  hasSources?: boolean;
  /** How sure the assistant was; null: not rated. */
  confidence?: 'low' | 'medium' | 'high' | null;
  createdById: number | null;
  acceptedById: number | null;
  /** Name of the person who accepted the draft (as it was then). */
  acceptedBy?: string | null;
  /** When the draft was accepted (ISO). */
  acceptedAt?: string | null;
}

export interface AnnotationBody {
  purpose?: string;
  value?: string;
  id?: string;
  type?: string;
}

export interface MaeDataTag {
  label: string;
  value: string;
  __isNew__?: boolean;
}

export interface MaeDataTarget {
  drawingState: string;
  fullCanvaXYWH: string;
  scale: number;
  svg: string;
}

export interface MaeData {
  tags: MaeDataTag[];
  target: MaeDataTarget;
  templateType: string;
  textBody: AnnotationBody;
}

export interface Annotation {
  id?: string;
  type?: string;
  projectId: string | number;
  projectName?: string;
  /** W3C creator: a name, an agent (`{ type, name }`) or a list: read it with `creatorName`. */
  creator?: unknown;
  lastEditor?: string;
  motivation?: string;
  creationDate?: string;
  /** W3C creation date (ISO), set by the backend when `creationDate` is missing. */
  created?: string;
  lastSavedDate?: string;
  target?: any;
  body?: AnnotationBody | AnnotationBody[];
  maeData?: MaeData;
  'mmu:version'?: string;
  /** Where the row comes from (server fields, not part of the W3C content). */
  mmu?: AnnotationMeta;
}
