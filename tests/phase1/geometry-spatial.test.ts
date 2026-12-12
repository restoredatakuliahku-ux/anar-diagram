import { describe, expect, it } from 'vitest';
import {
  computeResizedRect,
  fitRectToViewport,
  getShapeAABB,
  getShapeTransformHandles,
  hitTestShape,
  hitTestTransformHandles,
  rectsIntersect,
  zoomViewportAtPoint,
} from '@/engine/geometry/geometry';
import { SpatialIndex } from '@/engine/spatial/spatialIndex';
import { createDefaultPorts, type Rect, type ShapeNode } from '@/core/model/types';

function makeShape(overrides: Partial<ShapeNode> = {}): ShapeNode {
  return {
    id: 's1',
    kind: 'shape',
    shapeType: 'process',
    x: 100,
    y: 100,
    w: 100,
    h: 40,
    rotation: 0,
    style: { stroke: '#4F46E5', strokeWidth: 1.5, cornerRadius: 8 },
    ports: createDefaultPorts(),
    ...overrides,
  };
}

describe('Phase 1 Gate — Geometry & Rotated Hit-Testing', () => {
  it('accurately hit-tests rectangles across 0, 45, 90, and 180 degrees', () => {
    // Center is at (150, 120), w=100, h=40
    const s0 = makeShape({ rotation: 0 });
    expect(hitTestShape({ x: 190, y: 120 }, s0)).toBe(true);
    expect(hitTestShape({ x: 150, y: 155 }, s0)).toBe(false);

    // Rotated 90 deg: now tall (40 wide, 100 tall around (150, 120))
    const s90 = makeShape({ rotation: 90 });
    expect(hitTestShape({ x: 150, y: 160 }, s90)).toBe(true);
    expect(hitTestShape({ x: 190, y: 120 }, s90)).toBe(false);

    // Rotated 45 deg: corner moves diagonally along (+x, +y)
    const s45 = makeShape({ rotation: 45 });
    expect(hitTestShape({ x: 150 + 30, y: 120 + 30 }, s45)).toBe(true);
    expect(hitTestShape({ x: 150 + 30, y: 120 - 30 }, s45)).toBe(false);

    // Rotated 180 deg: identical area to 0 deg
    const s180 = makeShape({ rotation: 180 });
    expect(hitTestShape({ x: 190, y: 120 }, s180)).toBe(true);
    expect(hitTestShape({ x: 150, y: 155 }, s180)).toBe(false);
  });

  it('accurately hit-tests ellipse and diamond shapes', () => {
    const ellipse = makeShape({ shapeType: 'ellipse', x: 0, y: 0, w: 100, h: 100 });
    expect(hitTestShape({ x: 50, y: 50 }, ellipse)).toBe(true);
    // Corner (2, 2) is inside bounding box but outside ellipse
    expect(hitTestShape({ x: 2, y: 2 }, ellipse)).toBe(false);

    const diamond = makeShape({ shapeType: 'decision', x: 0, y: 0, w: 100, h: 100 });
    expect(hitTestShape({ x: 50, y: 50 }, diamond)).toBe(true);
    expect(hitTestShape({ x: 10, y: 10 }, diamond)).toBe(false);
  });

  it('computes rotated AABB and transform handles accurately', () => {
    const s90 = makeShape({ x: 100, y: 100, w: 100, h: 40, rotation: 90 });
    const aabb = getShapeAABB(s90);
    expect(aabb.w).toBeCloseTo(40, 3);
    expect(aabb.h).toBeCloseTo(100, 3);

    const handles = getShapeTransformHandles(s90, 1, true);
    expect(handles.some((h) => h.id === 'rotate')).toBe(true);
    expect(handles.some((h) => h.id === 'radius')).toBe(true);

    const rotHandle = handles.find((h) => h.id === 'rotate')!;
    expect(hitTestTransformHandles(rotHandle.point, handles, 1)).toBe('rotate');
  });

  it('resizes while preserving aspect ratio when requested', () => {
    const initial: Rect = { x: 0, y: 0, w: 100, h: 50 };
    const resized = computeResizedRect(initial, 'se', { x: 100, y: 10 }, true);
    expect(resized.w).toBeCloseTo(200, 3);
    expect(resized.h).toBeCloseTo(100, 3);
  });

  it('keeps cursor world coordinate fixed during zoom-to-cursor and fits page rect', () => {
    const vp = { offsetX: 50, offsetY: 50, zoom: 1 };
    const cursor = { x: 250, y: 150 };
    const zoomed = zoomViewportAtPoint(vp, cursor, 2);
    // World point before zoom: (200, 100). After zoom at 2x: 200*2 + offsetX === 250 -> offsetX === -150
    expect(zoomed.offsetX).toBeCloseTo(-150, 5);
    expect(zoomed.offsetY).toBeCloseTo(-50, 5);

    const fitted = fitRectToViewport({ x: 0, y: 0, w: 1000, h: 500 }, 1200, 800, 50);
    expect(fitted.zoom).toBeGreaterThan(0.5);
    expect(fitted.zoom).toBeLessThanOrEqual(2);
  });
});

describe('Phase 1 Gate — Quadtree SpatialIndex parity with brute-force', () => {
  it('matches brute-force rect and point queries across 2,000 shapes', () => {
    const items: { id: string; bounds: Rect }[] = [];
    for (let i = 0; i < 2000; i++) {
      const col = i % 50;
      const row = Math.floor(i / 50);
      items.push({
        id: `n-${i}`,
        bounds: { x: col * 140, y: row * 90, w: 100, h: 50 },
      });
    }

    const index = new SpatialIndex<string>(12, 8);
    index.bulkLoad(items);
    expect(index.size).toBe(2000);

    const queryArea: Rect = { x: 400, y: 250, w: 600, h: 420 };
    const treeIds = new Set(index.queryRect(queryArea).map((it) => it.id));
    const bruteIds = new Set(
      items.filter((it) => rectsIntersect(it.bounds, queryArea)).map((it) => it.id)
    );
    expect(treeIds).toEqual(bruteIds);

    const pointHit = index.queryPoint({ x: 140 * 3 + 20, y: 90 * 2 + 20 });
    expect(pointHit.map((p) => p.id)).toContain('n-103');
  });
});
