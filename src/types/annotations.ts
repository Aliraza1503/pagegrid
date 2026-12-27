import type { NormalizedPoint, NormalizedRect } from './pdf';

export type { NormalizedPoint, NormalizedRect };

export type AnnotationType =
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'straight_line'
  | 'note';

export type LineKind = 'rule' | 'callout' | 'margin_bar';

export type AnnotationTool =
  | 'select'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'straight_line'
  | 'note'
  | 'eraser';

export interface LineAnnotationData {
  start: NormalizedPoint;
  end: NormalizedPoint;
  kind: LineKind;
}

/**
 * Persisted annotation record stored in `pagegrid_db.annotations`.
 * All coordinates (`rects`, `line.start/end`, `pin`) are stored in canonical
 * unrotated [0..1] page space so zoom, resize, and 90° rotations never drift.
 */
export interface AnnotationRecord {
  id: string;
  docId: string;
  pageIndex: number;
  type: AnnotationType;
  rects: NormalizedRect[];
  line?: LineAnnotationData;
  pin?: NormalizedPoint;
  color: string;
  opacity: number;
  strokeWidth: number;
  comment?: string;
  quoteText?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AnnotationPreset {
  name: string;
  color: string;
}

export const ANNOTATION_COLOR_PRESETS: ReadonlyArray<AnnotationPreset> = [
  { name: 'Sunbeam', color: '#FACC15' },
  { name: 'Amber', color: '#FF7A1A' },
  { name: 'Mint', color: '#34D399' },
  { name: 'Cyan', color: '#2CA6C2' },
  { name: 'Coral', color: '#FF5A4F' },
  { name: 'Violet', color: '#A78BFA' },
];

export type AnnotationCommand =
  | {
      kind: 'CREATE';
      records: AnnotationRecord[];
    }
  | {
      kind: 'UPDATE';
      before: AnnotationRecord[];
      after: AnnotationRecord[];
    }
  | {
      kind: 'DELETE';
      records: AnnotationRecord[];
    }
  | {
      kind: 'BATCH';
      commands: AnnotationCommand[];
    };

export interface SnapAngleOptions {
  enabled?: boolean;
  /** Forces strict lock to 0° / 45° / 90° axes regardless of magnetic tolerance */
  shiftLock?: boolean;
  /** Magnetic snap tolerance in degrees (default 8°) */
  toleranceDeg?: number;
  /** Page width / height aspect ratio so 45° looks visually exact on non-square PDFs */
  aspectRatio?: number;
}

export interface SnapAngleResult {
  point: NormalizedPoint;
  angleDeg: number;
  snapped: boolean;
  snappedAngle: number | null;
}
