import { describe, expect, it } from 'vitest';
import {
  routeBatch,
  routeFastElbow,
  routeOrthogonalAStar,
  type ObstacleRect,
} from '@/engine/router/orthogonalRouter';

describe('Phase 0 Gate — Two-Tier Orthogonal Connector Router', () => {
  it('computes strictly orthogonal Tier-1 fast elbow segments', () => {
    const pts = routeFastElbow({ x: 0, y: 0 }, { x: 200, y: 120 });
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 200, y: 120 });
    for (let i = 1; i < pts.length; i++) {
      const orthogonal = pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y;
      expect(orthogonal).toBe(true);
    }
  });

  it('avoids blocking obstacle with Tier-2 A* orthogonal routing', () => {
    const obstacle: ObstacleRect = { id: 'obs-1', x: 80, y: 40, w: 60, h: 60 };
    const pts = routeOrthogonalAStar(
      { x: 20, y: 60 },
      { x: 200, y: 60 },
      [obstacle],
      20,
      4
    );

    expect(pts[0]).toEqual({ x: 20, y: 60 });
    expect(pts[pts.length - 1]).toEqual({ x: 200, y: 60 });
    expect(pts.length).toBeGreaterThan(2); // Must detour around obstacle

    for (let i = 1; i < pts.length; i++) {
      const orthogonal = pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y;
      expect(orthogonal).toBe(true);
    }

    // No intermediate vertex lies inside the obstacle
    for (const p of pts.slice(1, -1)) {
      const inside =
        p.x > obstacle.x &&
        p.x < obstacle.x + obstacle.w &&
        p.y > obstacle.y &&
        p.y < obstacle.y + obstacle.h;
      expect(inside).toBe(false);
    }
  });

  it('preserves monotonic revision ID in batch worker responses', () => {
    const response = routeBatch({
      revision: 42,
      cellSize: 20,
      padding: 8,
      obstacles: [{ id: 'o1', x: 100, y: 0, w: 40, h: 80 }],
      routes: [
        { id: 'c1', start: { x: 20, y: 40 }, end: { x: 200, y: 40 } },
        { id: 'c2', start: { x: 20, y: 140 }, end: { x: 200, y: 140 } },
      ],
    });
    expect(response.revision).toBe(42);
    expect(response.results).toHaveLength(2);
    expect(response.durationMs).toBeGreaterThanOrEqual(0);
  });
});
