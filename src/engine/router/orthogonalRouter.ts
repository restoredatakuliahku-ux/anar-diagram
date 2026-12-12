import type { Point, Rect } from '@/core/model/types';

export interface RouteRequestItem {
  id: string;
  start: Point;
  end: Point;
  excludeObstacleIds?: string[];
}

export interface ObstacleRect extends Rect {
  id: string;
}

export interface RouteResultItem {
  id: string;
  points: Point[];
}

export interface WorkerRouteRequest {
  revision: number;
  cellSize: number;
  padding: number;
  obstacles: ObstacleRect[];
  routes: RouteRequestItem[];
}

export interface WorkerRouteResponse {
  revision: number;
  durationMs: number;
  results: RouteResultItem[];
}

interface GridNode {
  gx: number;
  gy: number;
  g: number;
  f: number;
  dir: number; // 0 none, 1 H, 2 V
}

function snapToGrid(v: number, cell: number): number {
  return Math.round(v / cell);
}

function keyOf(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

function isBlocked(
  gx: number,
  gy: number,
  cell: number,
  padding: number,
  obstacles: ObstacleRect[]
): boolean {
  const px = gx * cell;
  const py = gy * cell;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (
      px >= o.x - padding &&
      px <= o.x + o.w + padding &&
      py >= o.y - padding &&
      py <= o.y + o.h + padding
    ) {
      return true;
    }
  }
  return false;
}

function simplifyOrthogonal(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const next = points[i + 1];
    const sameX = prev.x === curr.x && curr.x === next.x;
    const sameY = prev.y === curr.y && curr.y === next.y;
    if (!sameX && !sameY) {
      out.push(curr);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Tier-1 fast orthogonal elbow preview for 60 FPS interactive dragging.
 */
export function routeFastElbow(start: Point, end: Point): Point[] {
  if (start.x === end.x || start.y === end.y) {
    return [start, end];
  }
  const midX = Math.round((start.x + end.x) / 2);
  return simplifyOrthogonal([start, { x: midX, y: start.y }, { x: midX, y: end.y }, end]);
}

/**
 * Tier-2 A* orthogonal obstacle-avoiding router (pluggable with libavoid WASM in Phase 2).
 */
export function routeOrthogonalAStar(
  start: Point,
  end: Point,
  obstacles: ObstacleRect[],
  cellSize = 20,
  padding = 8,
  maxIterations = 2500
): Point[] {
  const sx = snapToGrid(start.x, cellSize);
  const sy = snapToGrid(start.y, cellSize);
  const ex = snapToGrid(end.x, cellSize);
  const ey = snapToGrid(end.y, cellSize);

  if (sx === ex && sy === ey) {
    return [start, end];
  }

  const minGx = Math.min(sx, ex) - 12;
  const maxGx = Math.max(sx, ex) + 12;
  const minGy = Math.min(sy, ey) - 12;
  const maxGy = Math.max(sy, ey) + 12;

  const open: GridNode[] = [
    { gx: sx, gy: sy, g: 0, f: Math.abs(ex - sx) + Math.abs(ey - sy), dir: 0 },
  ];
  const gScore = new Map<string, number>([[keyOf(sx, sy), 0]]);
  const cameFrom = new Map<string, string>();
  const closed = new Set<string>();

  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 2],
    [0, -1, 2],
  ];

  let iter = 0;
  let found = false;

  while (open.length > 0 && iter < maxIterations) {
    iter++;
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const current = open.splice(bestIdx, 1)[0];
    const currKey = keyOf(current.gx, current.gy);

    if (current.gx === ex && current.gy === ey) {
      found = true;
      break;
    }

    if (closed.has(currKey)) continue;
    closed.add(currKey);

    for (const [dx, dy, dirCode] of dirs) {
      const nx = current.gx + dx;
      const ny = current.gy + dy;
      if (nx < minGx || nx > maxGx || ny < minGy || ny > maxGy) continue;
      const nKey = keyOf(nx, ny);
      if (closed.has(nKey)) continue;

      const isEndpoint = (nx === ex && ny === ey) || (nx === sx && ny === sy);
      if (!isEndpoint && isBlocked(nx, ny, cellSize, padding, obstacles)) {
        continue;
      }

      const bendPenalty = current.dir !== 0 && current.dir !== dirCode ? 0.5 : 0;
      const tentativeG = current.g + 1 + bendPenalty;
      const prevG = gScore.get(nKey);
      if (prevG === undefined || tentativeG < prevG) {
        gScore.set(nKey, tentativeG);
        cameFrom.set(nKey, currKey);
        const h = Math.abs(ex - nx) + Math.abs(ey - ny);
        open.push({ gx: nx, gy: ny, g: tentativeG, f: tentativeG + h, dir: dirCode });
      }
    }
  }

  if (!found) {
    return routeFastElbow(start, end);
  }

  const rawPoints: Point[] = [];
  let cursor: string | undefined = keyOf(ex, ey);
  while (cursor) {
    const [cx, cy] = cursor.split(',').map(Number);
    rawPoints.push({ x: cx * cellSize, y: cy * cellSize });
    cursor = cameFrom.get(cursor);
  }
  rawPoints.reverse();
  rawPoints[0] = start;
  rawPoints[rawPoints.length - 1] = end;

  return simplifyOrthogonal(rawPoints);
}

export function routeBatch(request: WorkerRouteRequest): WorkerRouteResponse {
  const t0 = performance.now();
  const results: RouteResultItem[] = request.routes.map((item) => {
    const excluded = new Set(item.excludeObstacleIds ?? []);
    const activeObstacles =
      excluded.size === 0
        ? request.obstacles
        : request.obstacles.filter((o) => !excluded.has(o.id));
    const points = routeOrthogonalAStar(
      item.start,
      item.end,
      activeObstacles,
      request.cellSize,
      request.padding
    );
    return { id: item.id, points };
  });
  return {
    revision: request.revision,
    durationMs: performance.now() - t0,
    results,
  };
}
