import type {
  CanvasDimensions,
  LayoutMode,
  NormalizedPoint,
  NormalizedRect,
  PageOverlayContract,
  PageSize,
  RotationAngle,
  SpreadRow,
  ViewportPoint,
  ViewportRect,
  ZoomMode,
} from '../types/pdf';

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3.0;
export const DEFAULT_ZOOM = 1.0;
export const ZOOM_STEP = 0.25;
export const MAX_DPR = 2;
export const OVERSCAN_PAGES = 2;
export const PAGE_GAP_PX = 20;
export const DUAL_COLUMN_GAP_PX = 16;
export const VIEWPORT_PADDING_X = 32;
export const VIEWPORT_PADDING_Y = 24;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function clampZoom(zoom: number): number {
  const rounded = Math.round(clamp(zoom, MIN_ZOOM, MAX_ZOOM) * 100) / 100;
  return rounded;
}

export function stepZoom(currentScale: number, direction: 1 | -1): number {
  const target = currentScale + direction * ZOOM_STEP;
  // Snap gently to multiples of 0.25 when crossing from a non-standard fit scale
  const snapped = Math.round(target / ZOOM_STEP) * ZOOM_STEP;
  const candidate = Math.abs(snapped - currentScale) < 0.04 ? target : snapped;
  return clampZoom(candidate);
}

export function normalizeRotation(angle: number): RotationAngle {
  const normalized = ((angle % 360) + 360) % 360;
  switch (normalized) {
    case 90:
      return 90;
    case 180:
      return 180;
    case 270:
      return 270;
    default:
      return 0;
  }
}

export function getNextRotation(rotation: RotationAngle): RotationAngle {
  return normalizeRotation(rotation + 90);
}

export function getClampedDpr(devicePixelRatio?: number): number {
  const raw =
    devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  return Math.min(Math.max(raw, 1), MAX_DPR);
}

/**
 * Returns page dimensions rotated by the user-applied rotation angle.
 * Swaps width and height at 90° and 270°.
 */
export function getEffectivePageSize(base: PageSize, rotation: RotationAngle): PageSize {
  if (rotation === 90 || rotation === 270) {
    return {
      width: base.height,
      height: base.width,
    };
  }
  return {
    width: base.width,
    height: base.height,
  };
}

/**
 * Computes HiDPI canvas backing buffer dimensions clamped to `MAX_DPR` (2x),
 * while preserving exact CSS logical dimensions.
 */
export function getCanvasDimensions(
  logicalWidth: number,
  logicalHeight: number,
  devicePixelRatio?: number,
): CanvasDimensions {
  const dpr = getClampedDpr(devicePixelRatio);
  const cssWidth = Math.max(1, Math.round(logicalWidth));
  const cssHeight = Math.max(1, Math.round(logicalHeight));
  const pixelWidth = Math.max(1, Math.floor(cssWidth * dpr));
  const pixelHeight = Math.max(1, Math.floor(cssHeight * dpr));

  return {
    cssWidth,
    cssHeight,
    pixelWidth,
    pixelHeight,
    dpr,
  };
}

export function computeFitWidthScale(
  contentWidth: number,
  containerWidth: number,
  horizontalPadding: number = VIEWPORT_PADDING_X * 2,
): number {
  if (contentWidth <= 0 || containerWidth <= 0) return DEFAULT_ZOOM;
  const availableWidth = Math.max(120, containerWidth - horizontalPadding);
  return clampZoom(availableWidth / contentWidth);
}

export function computeFitPageScale(
  contentSize: PageSize,
  containerWidth: number,
  containerHeight: number,
  horizontalPadding: number = VIEWPORT_PADDING_X * 2,
  verticalPadding: number = VIEWPORT_PADDING_Y * 2,
): number {
  if (
    contentSize.width <= 0 ||
    contentSize.height <= 0 ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return DEFAULT_ZOOM;
  }

  const availableWidth = Math.max(120, containerWidth - horizontalPadding);
  const availableHeight = Math.max(120, containerHeight - verticalPadding);
  const widthRatio = availableWidth / contentSize.width;
  const heightRatio = availableHeight / contentSize.height;
  return clampZoom(Math.min(widthRatio, heightRatio));
}

export function resolveScale(
  zoomMode: ZoomMode,
  zoomLevel: number,
  contentSize: PageSize,
  containerWidth: number,
  containerHeight: number,
): number {
  switch (zoomMode) {
    case 'fit-width':
      return computeFitWidthScale(contentSize.width, containerWidth);
    case 'fit-page':
      return computeFitPageScale(contentSize, containerWidth, containerHeight);
    case 'custom':
    default:
      return clampZoom(zoomLevel);
  }
}

export function viewportPointToNormalized(
  px: number,
  py: number,
  viewportWidth: number,
  viewportHeight: number,
): NormalizedPoint {
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: clamp(px / viewportWidth, 0, 1),
    y: clamp(py / viewportHeight, 0, 1),
  };
}

export function normalizedPointToViewport(
  point: NormalizedPoint,
  viewportWidth: number,
  viewportHeight: number,
): ViewportPoint {
  return {
    x: clamp(point.x, 0, 1) * Math.max(0, viewportWidth),
    y: clamp(point.y, 0, 1) * Math.max(0, viewportHeight),
  };
}

export function viewportRectToNormalized(
  rect: ViewportRect,
  viewportWidth: number,
  viewportHeight: number,
): NormalizedRect {
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const x = clamp(rect.x / viewportWidth, 0, 1);
  const y = clamp(rect.y / viewportHeight, 0, 1);
  const width = clamp(rect.width / viewportWidth, 0, 1 - x);
  const height = clamp(rect.height / viewportHeight, 0, 1 - y);

  return { x, y, width, height };
}

export function normalizedRectToViewport(
  rect: NormalizedRect,
  viewportWidth: number,
  viewportHeight: number,
): ViewportRect {
  const safeWidth = Math.max(0, viewportWidth);
  const safeHeight = Math.max(0, viewportHeight);
  const x = clamp(rect.x, 0, 1);
  const y = clamp(rect.y, 0, 1);
  const width = clamp(rect.width, 0, 1 - x);
  const height = clamp(rect.height, 0, 1 - y);

  return {
    x: x * safeWidth,
    y: y * safeHeight,
    width: width * safeWidth,
    height: height * safeHeight,
  };
}

export function createPageOverlayContract(
  pageIndex: number,
  rotation: RotationAngle,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): PageOverlayContract {
  return {
    pageIndex,
    pageNumber: pageIndex + 1,
    rotation,
    scale,
    viewportWidth,
    viewportHeight,
    toNormalizedPoint: (px, py) =>
      viewportPointToNormalized(px, py, viewportWidth, viewportHeight),
    toViewportPoint: (point) =>
      normalizedPointToViewport(point, viewportWidth, viewportHeight),
    toNormalizedRect: (rect) =>
      viewportRectToNormalized(rect, viewportWidth, viewportHeight),
    toViewportRect: (rect) =>
      normalizedRectToViewport(rect, viewportWidth, viewportHeight),
  };
}

/**
 * Builds deterministic virtual rows for continuous, single, and dual spread layouts.
 * In `dual` mode, pages pair consecutively (`[0, 1]`, `[2, 3]`, ...), with an odd
 * trailing page centered alone.
 */
export function buildSpreadRows(pageCount: number, layoutMode: LayoutMode): SpreadRow[] {
  if (pageCount <= 0) return [];
  const rows: SpreadRow[] = [];

  if (layoutMode === 'dual') {
    for (let i = 0; i < pageCount; i += 2) {
      const pageIndices = i + 1 < pageCount ? [i, i + 1] : [i];
      rows.push({
        rowIndex: rows.length,
        pageIndices,
      });
    }
    return rows;
  }

  for (let i = 0; i < pageCount; i += 1) {
    rows.push({
      rowIndex: i,
      pageIndices: [i],
    });
  }
  return rows;
}

export function getRowIndexForPage(rows: readonly SpreadRow[], pageNumber: number): number {
  if (rows.length === 0) return 0;
  const targetIndex = Math.max(0, pageNumber - 1);
  const found = rows.findIndex((row) => row.pageIndices.includes(targetIndex));
  return found >= 0 ? found : 0;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}
