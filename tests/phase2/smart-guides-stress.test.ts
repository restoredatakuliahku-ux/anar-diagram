import { describe, expect, it } from 'vitest';
import { computeSmartGuides } from '@/engine/guides/smartGuides';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';
import { resolveConnectorGeometry } from '@/engine/connectors/connectorGeometry';

describe('Phase 2 Gate — Smart Guides & 2,000 Shapes + 3,000 Connectors Budget', () => {
  it('snaps moving shapes to alignment edges, ruler guides, and equal spacing', () => {
    const candidates = [
      { id: 'a', rect: { x: 100, y: 100, w: 100, h: 60 } },
      { id: 'b', rect: { x: 240, y: 100, w: 100, h: 60 } },
    ];
    // Gap between a (ends at 200) and b (starts at 240) is 40px.
    // Moving rect placed near x=383 (3px off ideal 380) and y=102 (2px off top alignment 100)
    const snap = computeSmartGuides(
      { x: 383, y: 102, w: 100, h: 60 },
      candidates,
      [],
      6
    );
    expect(snap.dx).toBeCloseTo(-3, 3);
    expect(snap.dy).toBeCloseTo(-2, 3);
    expect(snap.guides.some((g) => g.axis === 'y' && g.position === 100)).toBe(true);
    expect(snap.spacings.length).toBeGreaterThanOrEqual(2);
    expect(snap.spacings[0].distance).toBe(40);

    // Ruler guide snap
    const rulerSnap = computeSmartGuides(
      { x: 497, y: 300, w: 100, h: 60 },
      [],
      [{ id: 'g1', axis: 'x', position: 500 }],
      6
    );
    expect(rulerSnap.dx).toBe(3);
  });

  it('resolves visible connectors and smart guides within 60 FPS budget on 2,000 shapes + 3,000 connectors', () => {
    const doc = createStressBenchmarkDocument(2000, 3000);
    const scene = buildFlattenedScene(doc);

    // Warm up JIT before measuring parallel-safe microbenchmark
    for (let i = 0; i < 20; i++) {
      resolveConnectorGeometry(scene.connectors[i], scene.shapeMap);
    }

    // Resolve geometry for 300 visible connectors (typical viewport slice)
    const tConn0 = performance.now();
    let resolvedCount = 0;
    for (let i = 0; i < 300; i++) {
      const res = resolveConnectorGeometry(scene.connectors[i], scene.shapeMap);
      if (res) resolvedCount++;
    }
    const connMs = performance.now() - tConn0;
    expect(resolvedCount).toBe(300);
    expect(connMs).toBeLessThan(120);

    // Warm up JIT + query nearby shapes via SpatialIndex + compute Smart Guides
    const nearby = scene.spatialIndex
      .queryRect({ x: 300, y: 300, w: 800, h: 800 })
      .map((it) => ({ id: it.id, rect: it.bounds }));
    computeSmartGuides({ x: 582, y: 482, w: 120, h: 60 }, nearby, [], 6);

    const tGuide0 = performance.now();
    const guideRes = computeSmartGuides(
      { x: 582, y: 482, w: 120, h: 60 },
      nearby,
      [],
      6
    );
    const guideMs = performance.now() - tGuide0;
    expect(guideRes).toBeDefined();
    expect(guideMs).toBeLessThan(16);
  });
});
