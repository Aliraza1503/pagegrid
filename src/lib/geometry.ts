import type {
  NormalizedPoint,
  NormalizedRect,
  SnapAngleOptions,
  SnapAngleResult,
} from '../types/annotations';
import type { RotationAngle } from '../types/pdf';
import { clamp, normalizeRotation } from './viewportMath';

const DEFAULT_Y_TOLERANCE = 0.008;
const DEFAULT_MAX_HORIZONTAL_GAP = 0.035;
const DEFAULT_SNAP_TOLERANCE_DEG = 8;
const SNAP_ANGLES_DEG: ReadonlyArray<number> = [
  0, 45, 90, 135, 180, -45, -90, -135, -180,
];

export function clampNormalizedPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: clamp(point.x, 0, 1),
    y: clamp(point.y, 0, 1),
  };
}

export function clampNormalizedRect(rect: NormalizedRect): NormalizedRect {
  const left = clamp(rect.x, 0, 1);
  const top = clamp(rect.y, 0, 1);
  const right = clamp(rect.x + rect.width, 0, 1);
  const bottom = clamp(rect.y + rect.height, 0, 1);
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/**
 * Rotates a normalized [0..1] point clockwise from canonical unrotated page space
 * into rotated display space (`0 | 90 | 180 | 270`).
 */
export function rotateNormalizedPoint(
  point: NormalizedPoint,
  rotation: RotationAngle,
): NormalizedPoint {
  const angle = normalizeRotation(rotation);
  const p = clampNormalizedPoint(point);

  switch (angle) {
    case 90:
      return clampNormalizedPoint({ x: 1 - p.y, y: p.x });
    case 180:
      return clampNormalizedPoint({ x: 1 - p.x, y: 1 - p.y });
    case 270:
      return clampNormalizedPoint({ x: p.y, y: 1 - p.x });
    case 0:
    default:
      return p;
  }
}

/**
 * Maps a point from rotated display space back into canonical unrotated [0..1] page space.
 */
export function unrotateNormalizedPoint(
  point: NormalizedPoint,
  rotation: RotationAngle,
): NormalizedPoint {
  const inverse = normalizeRotation(360 - normalizeRotation(rotation));
  return rotateNormalizedPoint(point, inverse);
}

/**
 * Rotates a normalized [0..1] rectangle clockwise from canonical unrotated page space
 * into rotated display space (`0 | 90 | 180 | 270`).
 */
export function rotateNormalizedRect(
  rect: NormalizedRect,
  rotation: RotationAngle,
): NormalizedRect {
  const angle = normalizeRotation(rotation);
  const r = clampNormalizedRect(rect);

  switch (angle) {
    case 90:
      return clampNormalizedRect({
        x: 1 - (r.y + r.height),
        y: r.x,
        width: r.height,
        height: r.width,
      });
    case 180:
      return clampNormalizedRect({
        x: 1 - (r.x + r.width),
        y: 1 - (r.y + r.height),
        width: r.width,
        height: r.height,
      });
    case 270:
      return clampNormalizedRect({
        x: r.y,
        y: 1 - (r.x + r.width),
        width: r.height,
        height: r.width,
      });
    case 0:
    default:
      return r;
  }
}

/**
 * Maps a rectangle from rotated display space back into canonical unrotated [0..1] page space.
 */
export function unrotateNormalizedRect(
  rect: NormalizedRect,
  rotation: RotationAngle,
): NormalizedRect {
  const inverse = normalizeRotation(360 - normalizeRotation(rotation));
  return rotateNormalizedRect(rect, inverse);
}

export interface MergeLineRectsOptions {
  /** Maximum difference between vertical centers to consider two rects on the same line */
  yTolerance?: number;
  /** Maximum horizontal gap to bridge between consecutive word spans on the same line */
  maxHorizontalGap?: number;
}

/**
 * Fuses fragmented DOM glyph/word rectangles on the same line into smooth,
 * uniform horizontal highlight bands with zero jagged stair-stepping.
 */
export function mergeLineRects(
  rects: readonly NormalizedRect[],
  yTolerance: number = DEFAULT_Y_TOLERANCE,
  maxHorizontalGap: number = DEFAULT_MAX_HORIZONTAL_GAP,
): NormalizedRect[] {
  const cleaned = rects
    .map(clampNormalizedRect)
    .filter((r) => r.width > 0.0005 && r.height > 0.0005);

  if (cleaned.length === 0) return [];

  // Sort top-to-bottom by vertical midpoint, then left-to-right.
  const sorted = [...cleaned].sort((a, b) => {
    const aCenter = a.y + a.height / 2;
    const bCenter = b.y + b.height / 2;
    if (Math.abs(aCenter - bCenter) > yTolerance) {
      return aCenter - bCenter;
    }
    return a.x - b.x;
  });

  // Step 1: bucket rects by vertical line band.
  interface LineBucket {
    avgCenterY: number;
    items: NormalizedRect[];
  }

  const buckets: LineBucket[] = [];
  for (const rect of sorted) {
    const centerY = rect.y + rect.height / 2;
    let target: LineBucket | undefined;

    for (const bucket of buckets) {
      if (Math.abs(centerY - bucket.avgCenterY) <= yTolerance) {
        target = bucket;
        break;
      }
    }

    if (target) {
      target.items.push(rect);
      const total = target.items.reduce((acc, item) => acc + item.y + item.height / 2, 0);
      target.avgCenterY = total / target.items.length;
    } else {
      buckets.push({
        avgCenterY: centerY,
        items: [rect],
      });
    }
  }

  // Step 2: within each line bucket, sort left-to-right and merge overlapping or adjacent runs,
  // normalizing top/bottom across the merged run so bands have crisp level edges.
  const merged: NormalizedRect[] = [];
  for (const bucket of buckets) {
    const lineItems = [...bucket.items].sort((a, b) => a.x - b.x);
    let current: NormalizedRect | null = null;

    for (const rect of lineItems) {
      if (!current) {
        current = { ...rect };
        continue;
      }

      const currentRight = current.x + current.width;
      const rectRight = rect.x + rect.width;
      const gap = rect.x - currentRight;

      if (gap <= maxHorizontalGap) {
        const nextLeft = Math.min(current.x, rect.x);
        const nextRight = Math.max(currentRight, rectRight);
        const nextTop = Math.min(current.y, rect.y);
        const nextBottom = Math.max(current.y + current.height, rect.y + rect.height);
        current = clampNormalizedRect({
          x: nextLeft,
          y: nextTop,
          width: nextRight - nextLeft,
          height: nextBottom - nextTop,
        });
      } else {
        merged.push(current);
        current = { ...rect };
      }
    }

    if (current) {
      merged.push(current);
    }
  }

  // Sort final output top-to-bottom, left-to-right.
  return merged.sort((a, b) => {
    if (Math.abs(a.y - b.y) > yTolerance) return a.y - b.y;
    return a.x - b.x;
  });
}

/**
 * Extracts normalized canonical unrotated [0..1] rectangles from a DOM `Range`
 * intersected against `pageEl`'s bounding box.
 */
export function rectFromDomRange(
  range: Range,
  pageEl: Element,
  rotation: RotationAngle,
): NormalizedRect[] {
  const pageBox = pageEl.getBoundingClientRect();
  if (pageBox.width <= 0 || pageBox.height <= 0) {
    return [];
  }

  const clientRects = Array.from(range.getClientRects());
  const normalized: NormalizedRect[] = [];

  for (const cr of clientRects) {
    if (cr.width < 1 || cr.height < 1) continue;

    const left = Math.max(cr.left, pageBox.left);
    const top = Math.max(cr.top, pageBox.top);
    const right = Math.min(cr.right, pageBox.right);
    const bottom = Math.min(cr.bottom, pageBox.bottom);

    if (right - left < 1 || bottom - top < 1) continue;

    const rotatedRect: NormalizedRect = {
      x: (left - pageBox.left) / pageBox.width,
      y: (top - pageBox.top) / pageBox.height,
      width: (right - left) / pageBox.width,
      height: (bottom - top) / pageBox.height,
    };

    const canonical = unrotateNormalizedRect(rotatedRect, rotation);
    normalized.push(canonical);
  }

  return normalized;
}

/**
 * Ray-clamps `(start + t * dir)` so the endpoint stays inside `[0, 1] x [0, 1]`
 * while preserving the exact angle of the segment.
 */
function clampPointAlongRay(
  start: NormalizedPoint,
  dx: number,
  dy: number,
): NormalizedPoint {
  let maxT = 1;

  if (dx > 0) {
    maxT = Math.min(maxT, (1 - start.x) / dx);
  } else if (dx < 0) {
    maxT = Math.min(maxT, -start.x / dx);
  }

  if (dy > 0) {
    maxT = Math.min(maxT, (1 - start.y) / dy);
  } else if (dy < 0) {
    maxT = Math.min(maxT, -start.y / dy);
  }

  const safeT = Math.max(0, Math.min(1, maxT));
  return clampNormalizedPoint({
    x: start.x + dx * safeT,
    y: start.y + dy * safeT,
  });
}

/**
 * Snaps a straight-line endpoint relative to `start` toward `0°`, `45°`, or `90°` axes.
 * Supports magnetic snapping (`enabled`), strict `Shift`-key lock (`shiftLock`),
 * non-square page aspect correction, and angle-preserving page-boundary clamping.
 */
export function snapAngle(
  start: NormalizedPoint,
  current: NormalizedPoint,
  options: SnapAngleOptions = {},
): SnapAngleResult {
  const safeStart = clampNormalizedPoint(start);
  const safeCurrent = clampNormalizedPoint(current);
  const enabled = options.enabled ?? true;
  const shiftLock = options.shiftLock ?? false;
  const toleranceDeg = options.toleranceDeg ?? DEFAULT_SNAP_TOLERANCE_DEG;
  const aspectRatio =
    options.aspectRatio && Number.isFinite(options.aspectRatio) && options.aspectRatio > 0
      ? options.aspectRatio
      : 1;

  // Work in isotropic (visual-square) units so 45° diagonals stay visually 45° on US Letter / A4.
  const vx = (safeCurrent.x - safeStart.x) * aspectRatio;
  const vy = safeCurrent.y - safeStart.y;
  const length = Math.hypot(vx, vy);

  if (length < 1e-6) {
    return {
      point: safeStart,
      angleDeg: 0,
      snapped: false,
      snappedAngle: null,
    };
  }

  const rawAngleDeg = (Math.atan2(vy, vx) * 180) / Math.PI;

  if (!enabled && !shiftLock) {
    return {
      point: safeCurrent,
      angleDeg: rawAngleDeg,
      snapped: false,
      snappedAngle: null,
    };
  }

  let bestTarget = SNAP_ANGLES_DEG[0] ?? 0;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const target of SNAP_ANGLES_DEG) {
    const delta = Math.abs(rawAngleDeg - target);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestTarget = target;
    }
  }

  const shouldSnap = shiftLock || bestDelta <= toleranceDeg;
  if (!shouldSnap) {
    return {
      point: safeCurrent,
      angleDeg: rawAngleDeg,
      snapped: false,
      snappedAngle: null,
    };
  }

  const rad = (bestTarget * Math.PI) / 180;
  const snappedVx = Math.cos(rad) * length;
  const snappedVy = Math.sin(rad) * length;
  const dx = snappedVx / aspectRatio;
  const dy = snappedVy;

  const clampedEnd = clampPointAlongRay(safeStart, dx, dy);
  const displayAngle = ((Math.round(bestTarget) % 180) + 180) % 180;

  return {
    point: clampedEnd,
    angleDeg: displayAngle === 180 ? 0 : displayAngle,
    snapped: true,
    snappedAngle: displayAngle === 180 ? 0 : displayAngle,
  };
}

/**
 * Generates a unique identifier for annotation records.
 */
export function createAnnotationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ann_${crypto.randomUUID()}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `ann_${Date.now().toString(36)}_${randomPart}`;
}
