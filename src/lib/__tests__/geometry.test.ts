import { describe, expect, it } from 'vitest';
import {
  mergeLineRects,
  rectFromDomRange,
  rotateNormalizedPoint,
  rotateNormalizedRect,
  snapAngle,
  unrotateNormalizedPoint,
  unrotateNormalizedRect,
} from '../geometry';
import type { NormalizedPoint, NormalizedRect } from '../../types/annotations';
import type { RotationAngle } from '../../types/pdf';

const ROTATIONS: ReadonlyArray<RotationAngle> = [0, 90, 180, 270];

function expectPointClose(actual: NormalizedPoint, expected: NormalizedPoint, eps = 1e-5): void {
  expect(actual.x).toBeCloseTo(expected.x, -Math.log10(eps));
  expect(actual.y).toBeCloseTo(expected.y, -Math.log10(eps));
}

function expectRectClose(actual: NormalizedRect, expected: NormalizedRect, eps = 1e-5): void {
  expect(actual.x).toBeCloseTo(expected.x, -Math.log10(eps));
  expect(actual.y).toBeCloseTo(expected.y, -Math.log10(eps));
  expect(actual.width).toBeCloseTo(expected.width, -Math.log10(eps));
  expect(actual.height).toBeCloseTo(expected.height, -Math.log10(eps));
}

describe('mergeLineRects', () => {
  it('fuses fragmented glyphs on the same line into one level band', () => {
    const fragments: NormalizedRect[] = [
      { x: 0.1, y: 0.201, width: 0.08, height: 0.02 },
      { x: 0.185, y: 0.198, width: 0.12, height: 0.024 }, // slight ascender
      { x: 0.31, y: 0.2, width: 0.09, height: 0.022 }, // small word gap
    ];

    const merged = mergeLineRects(fragments, 0.008);
    expect(merged).toHaveLength(1);
    const band = merged[0];
    expect(band).toBeDefined();
    if (!band) return;

    expectRectClose(band, {
      x: 0.1,
      y: 0.198,
      width: 0.3,
      height: 0.024,
    });
  });

  it('separates multi-line selections and orders them top-to-bottom', () => {
    const rects: NormalizedRect[] = [
      { x: 0.1, y: 0.32, width: 0.25, height: 0.02 },
      { x: 0.1, y: 0.2, width: 0.2, height: 0.02 },
      { x: 0.31, y: 0.201, width: 0.18, height: 0.019 },
      { x: 0.1, y: 0.26, width: 0.35, height: 0.02 },
    ];

    const merged = mergeLineRects(rects, 0.008);
    expect(merged).toHaveLength(3);
    expect(merged[0]?.y).toBeCloseTo(0.2, 4);
    expect(merged[0]?.width).toBeCloseTo(0.39, 4);
    expect(merged[1]?.y).toBeCloseTo(0.26, 4);
    expect(merged[2]?.y).toBeCloseTo(0.32, 4);
  });

  it('keeps distinct columns on the same line separated across wide gutters', () => {
    const rects: NormalizedRect[] = [
      { x: 0.08, y: 0.4, width: 0.32, height: 0.02 },
      { x: 0.56, y: 0.401, width: 0.3, height: 0.02 },
    ];

    const merged = mergeLineRects(rects, 0.008, 0.035);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.x).toBeCloseTo(0.08, 4);
    expect(merged[1]?.x).toBeCloseTo(0.56, 4);
  });

  it('filters degenerate rects and clamps coordinates strictly to [0, 1]', () => {
    const rects: NormalizedRect[] = [
      { x: -0.05, y: 0.1, width: 0.2, height: 0.02 },
      { x: 0.9, y: 0.1, width: 0.2, height: 0.02 },
      { x: 0.3, y: 0.1, width: 0, height: 0.02 },
    ];

    const merged = mergeLineRects(rects, 0.008);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.x).toBe(0);
    expect(merged[0]?.width).toBeCloseTo(0.15, 4);
    expect(merged[1]?.x).toBeCloseTo(0.9, 4);
    expect(merged[1] ? merged[1].x + merged[1].width : 0).toBeLessThanOrEqual(1);
  });
});

describe('snapAngle', () => {
  it('magnetically snaps near-horizontal drags to 0°', () => {
    const result = snapAngle(
      { x: 0.1, y: 0.5 },
      { x: 0.6, y: 0.53 }, // ~3.4° tilt
      { enabled: true, toleranceDeg: 8 },
    );

    expect(result.snapped).toBe(true);
    expect(result.snappedAngle).toBe(0);
    expect(result.point.y).toBeCloseTo(0.5, 5);
    expect(result.point.x).toBeGreaterThan(0.59);
  });

  it('magnetically snaps near-vertical drags to 90°', () => {
    const result = snapAngle(
      { x: 0.25, y: 0.15 },
      { x: 0.27, y: 0.65 }, // ~2.3° off vertical
      { enabled: true, toleranceDeg: 8 },
    );

    expect(result.snapped).toBe(true);
    expect(result.snappedAngle).toBe(90);
    expect(result.point.x).toBeCloseTo(0.25, 5);
    expect(result.point.y).toBeGreaterThan(0.64);
  });

  it('magnetically snaps near-diagonal drags to 45° with non-square aspect ratio', () => {
    const letterAspect = 612 / 792;
    const start = { x: 0.2, y: 0.2 };
    const visualDx = 0.25;
    const visualDy = 0.26; // slightly off 45° visually
    const end = { x: start.x + visualDx / letterAspect, y: start.y + visualDy };

    const result = snapAngle(start, end, {
      enabled: true,
      toleranceDeg: 8,
      aspectRatio: letterAspect,
    });

    expect(result.snapped).toBe(true);
    expect(result.snappedAngle).toBe(45);
    const outVisualDx = (result.point.x - start.x) * letterAspect;
    const outVisualDy = result.point.y - start.y;
    expect(outVisualDx).toBeCloseTo(outVisualDy, 5);
  });

  it('leaves mid-angle drags unsnapped when Shift lock is off', () => {
    const result = snapAngle(
      { x: 0.1, y: 0.1 },
      { x: 0.6, y: 0.3 }, // ~21.8°
      { enabled: true, shiftLock: false, toleranceDeg: 8 },
    );

    expect(result.snapped).toBe(false);
    expect(result.snappedAngle).toBeNull();
    expectPointClose(result.point, { x: 0.6, y: 0.3 });
  });

  it('enforces strict axis lock when Shift is held even beyond tolerance', () => {
    const lockedToZero = snapAngle(
      { x: 0.1, y: 0.5 },
      { x: 0.6, y: 0.68 }, // ~19.8° -> locks to 0°
      { enabled: false, shiftLock: true },
    );
    expect(lockedToZero.snapped).toBe(true);
    expect(lockedToZero.snappedAngle).toBe(0);
    expect(lockedToZero.point.y).toBeCloseTo(0.5, 5);

    const lockedTo45 = snapAngle(
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.38 }, // ~35.0° -> locks to 45°
      { enabled: false, shiftLock: true },
    );
    expect(lockedTo45.snapped).toBe(true);
    expect(lockedTo45.snappedAngle).toBe(45);
    expect(lockedTo45.point.x - 0.1).toBeCloseTo(lockedTo45.point.y - 0.1, 5);
  });

  it('clamps snapped diagonal endpoints inside [0, 1] while preserving exact 45° angle', () => {
    const start = { x: 0.85, y: 0.8 };
    const result = snapAngle(
      start,
      { x: 1.0, y: 0.99 },
      { enabled: true, shiftLock: true },
    );

    expect(result.snapped).toBe(true);
    expect(result.point.x).toBeLessThanOrEqual(1);
    expect(result.point.y).toBeLessThanOrEqual(1);
    expect(result.point.x - start.x).toBeCloseTo(result.point.y - start.y, 5);
  });
});

describe('rotation transforms', () => {
  const samplePoint: NormalizedPoint = { x: 0.2, y: 0.1 };
  const sampleRect: NormalizedRect = { x: 0.1, y: 0.2, width: 0.3, height: 0.12 };

  it('maps normalized points clockwise across 0/90/180/270', () => {
    expectPointClose(rotateNormalizedPoint(samplePoint, 0), { x: 0.2, y: 0.1 });
    expectPointClose(rotateNormalizedPoint(samplePoint, 90), { x: 0.9, y: 0.2 });
    expectPointClose(rotateNormalizedPoint(samplePoint, 180), { x: 0.8, y: 0.9 });
    expectPointClose(rotateNormalizedPoint(samplePoint, 270), { x: 0.1, y: 0.8 });
  });

  it('round-trips points losslessly across all rotation angles', () => {
    for (const rot of ROTATIONS) {
      const forward = rotateNormalizedPoint(samplePoint, rot);
      const back = unrotateNormalizedPoint(forward, rot);
      expectPointClose(back, samplePoint);
    }
  });

  it('returns to the original point after four 90° clockwise steps', () => {
    let p = samplePoint;
    for (let i = 0; i < 4; i += 1) {
      p = rotateNormalizedPoint(p, 90);
    }
    expectPointClose(p, samplePoint);
  });

  it('rotates and unrotates rectangles losslessly across all rotation angles', () => {
    for (const rot of ROTATIONS) {
      const forward = rotateNormalizedRect(sampleRect, rot);
      const back = unrotateNormalizedRect(forward, rot);
      expectRectClose(back, sampleRect);
    }

    expectRectClose(rotateNormalizedRect(sampleRect, 90), {
      x: 0.68,
      y: 0.1,
      width: 0.12,
      height: 0.3,
    });
  });
});

describe('rectFromDomRange', () => {
  function createMockDomRect(left: number, top: number, width: number, height: number): DOMRect {
    return {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    } as DOMRect;
  }

  it('normalizes, clips, and unrotates DOM Range client rects', () => {
    const mockPageEl = {
      getBoundingClientRect: () => createMockDomRect(100, 50, 500, 1000),
    } as unknown as Element;

    const mockRange = {
      getClientRects: () => [
        // Inside page bounds
        createMockDomRect(200, 250, 100, 20),
        // Partially off right edge -> clipped to right=600
        createMockDomRect(550, 250, 100, 20),
        // Degenerate rect -> ignored
        createMockDomRect(200, 250, 0, 20),
        // Completely outside page -> ignored
        createMockDomRect(0, 0, 50, 20),
      ],
    } as unknown as Range;

    const unrotated = rectFromDomRange(mockRange, mockPageEl, 0);
    expect(unrotated).toHaveLength(2);
    expectRectClose(unrotated[0]!, { x: 0.2, y: 0.2, width: 0.2, height: 0.02 });
    expectRectClose(unrotated[1]!, { x: 0.9, y: 0.2, width: 0.1, height: 0.02 });

    // Verify 90°-rotated capture unrotates back to canonical unrotated page coordinates.
    const rotatedView = rectFromDomRange(mockRange, mockPageEl, 90);
    expect(rotatedView).toHaveLength(2);
    expectRectClose(rotatedView[0]!, unrotateNormalizedRect(unrotated[0]!, 90));
  });
});
