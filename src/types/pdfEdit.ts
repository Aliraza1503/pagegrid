import type { NormalizedRect } from './annotations';
import type { RotationAngle } from './pdf';

export type ExportMode = 'native-annotations' | 'flattened-vector';

/**
 * Describes a single output page relative to the source document.
 * Omitting a `sourceIndex` deletes that page; re-ordering the array reorders pages.
 */
export interface PageOp {
  id: string;
  sourceIndex: number;
  /** Additional clockwise rotation delta applied on top of the source page's `/Rotate` */
  rotationDelta: RotationAngle;
}

export type SignatureKind = 'draw' | 'type' | 'upload';

export interface SignatureRecord {
  id: string;
  name: string;
  kind: SignatureKind;
  /** PNG data URL with transparent background */
  dataUrl: string;
  /** Width / height ratio of the signature graphic */
  aspectRatio: number;
  createdAt: number;
}

/**
 * Placed signature instance stored in canonical unrotated normalized [0..1] page space.
 */
export interface PlacedSignature {
  id: string;
  signatureId: string;
  pageIndex: number;
  rect: NormalizedRect;
  /** Cached transparent PNG data URL so export/render works even if signature library item is deleted */
  dataUrl: string;
  createdAt: number;
}

export type FormFieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown';

export type FormFieldValue = string | boolean;

export interface FormFieldDescriptor {
  name: string;
  kind: FormFieldKind;
  pageIndex: number;
  /** Canonical unrotated normalized [0..1] widget bounding rect */
  rect: NormalizedRect;
  options?: string[];
  readOnly?: boolean;
  multiline?: boolean;
}

export interface DocumentMetadataEdit {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
}

export interface DocumentEditsRecord {
  docId: string;
  pageOps: PageOp[];
  placedSignatures: PlacedSignature[];
  formValues: Record<string, FormFieldValue>;
  metadata: DocumentMetadataEdit;
  updatedAt: number;
}

export interface ExportPdfOptions {
  mode: ExportMode;
  includeAnnotations?: boolean;
  includeSignatures?: boolean;
  includeFormValues?: boolean;
  includeMetadata?: boolean;
  flattenForms?: boolean;
  applyPageOps?: boolean;
}

export interface ExportPdfResult {
  bytes: Uint8Array;
  modeUsed: ExportMode;
  fallbackReason?: string;
  pageCount: number;
  annotationCount: number;
  signatureCount: number;
}
