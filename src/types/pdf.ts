export type ReadingTheme = 'light' | 'dark' | 'sepia';

/**
 * Presentation filter applied to the PDF canvas when reading in Dark mode.
 * Defaults to `'dim'` (soft low-glare reduction) so straight-line highlight colors
 * remain recognizable rather than naively inverted.
 */
export type CanvasFilterMode = 'dim' | 'original' | 'invert';

export type LibraryFormatFilter = 'all' | 'pdf' | 'doc' | 'sheet' | 'slide';

export type LayoutMode = 'continuous' | 'single' | 'dual';

export type RotationAngle = 0 | 90 | 180 | 270;

export type ZoomMode = 'custom' | 'fit-width' | 'fit-page';

export type PasswordErrorReason = 'need-password' | 'incorrect-password';

export interface DocumentRecord {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  blob: Blob;
  lastPage: number;
  scrollRatio: number;
  zoomMode: ZoomMode;
  zoomLevel: number;
  rotation: RotationAngle;
  theme: ReadingTheme;
  layoutMode: LayoutMode;
  updatedAt: number;
}

export type DocumentSummary = Omit<DocumentRecord, 'blob'>;

export interface DocumentMeta {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  updatedAt: number;
}

export type DocumentReadingStatePatch = Partial<
  Pick<
    DocumentRecord,
    'lastPage' | 'scrollRatio' | 'zoomMode' | 'zoomLevel' | 'rotation' | 'theme' | 'layoutMode' | 'updatedAt'
  >
>;

export interface PageSize {
  width: number;
  height: number;
}

export interface PageMetrics {
  /** 0-based page index */
  pageIndex: number;
  /** 1-based page number */
  pageNumber: number;
  /** Unscaled width in PDF points at rotation 0 relative to document's intrinsic rotation */
  width: number;
  /** Unscaled height in PDF points at rotation 0 relative to document's intrinsic rotation */
  height: number;
  /** Page's intrinsic rotation stored inside the PDF (0, 90, 180, 270) */
  intrinsicRotation: RotationAngle;
}

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  /** Normalized horizontal coordinate in [0..1] */
  x: number;
  /** Normalized vertical coordinate in [0..1] */
  y: number;
}

export interface NormalizedRect {
  /** Normalized left offset in [0..1] */
  x: number;
  /** Normalized top offset in [0..1] */
  y: number;
  /** Normalized width in [0..1] */
  width: number;
  /** Normalized height in [0..1] */
  height: number;
}

/**
 * Contract exposed by every rendered PDF page container so Stage 2 can mount
 * straight-line SVG/Canvas annotation overlays using normalized [0..1] coordinates
 * without refactoring the Stage 1 rendering engine or viewport.
 */
export interface PageOverlayContract {
  /** 0-based page index matching `data-page-index` and `data-page-overlay` */
  readonly pageIndex: number;
  /** 1-based display page number */
  readonly pageNumber: number;
  /** User-applied rotation angle on top of intrinsic page rotation */
  readonly rotation: RotationAngle;
  /** Effective CSS scale factor currently applied to the page */
  readonly scale: number;
  /** Logical CSS width of the rendered page container in px */
  readonly viewportWidth: number;
  /** Logical CSS height of the rendered page container in px */
  readonly viewportHeight: number;
  /** Convert a page-local CSS pixel point to normalized [0..1] coordinates */
  toNormalizedPoint(px: number, py: number): NormalizedPoint;
  /** Convert a normalized [0..1] point to page-local CSS pixel coordinates */
  toViewportPoint(point: NormalizedPoint): ViewportPoint;
  /** Convert a page-local CSS pixel rectangle to normalized [0..1] coordinates */
  toNormalizedRect(rect: ViewportRect): NormalizedRect;
  /** Convert a normalized [0..1] rectangle to page-local CSS pixel coordinates */
  toViewportRect(rect: NormalizedRect): ViewportRect;
}

export interface CanvasDimensions {
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
  dpr: number;
}

export interface SpreadRow {
  rowIndex: number;
  /** 0-based page indices rendered side-by-side inside this row */
  pageIndices: number[];
}

export interface NavigationRequest {
  page: number;
  nonce: number;
}
