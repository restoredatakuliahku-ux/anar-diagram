import type {
  ConnectorNode,
  Point,
  PortDirection,
  ShapeNode,
} from '@/core/model/types';
import {
  directionVector,
  resolveConnectorEndpoints,
} from '@/engine/connectors/portGeometry';
import {
  computeSequenceMessagePoints,
  getSequenceMessageData,
} from '@/engine/domains/umlSequence';
import { routeFastElbow } from '@/engine/router/orthogonalRouter';

export type ArrowMarkerType =
  | 'none'
  | 'arrow'
  | 'open'
  | 'diamond'
  | 'diamond-filled'
  | 'circle'
  | 'crow-one'
  | 'crow-many'
  | 'crow-zero-one'
  | 'crow-zero-many'
  | 'uml-inheritance'
  | 'uml-aggregation'
  | 'uml-composition';

export const ARROW_MARKER_TYPES: ArrowMarkerType[] = [
  'none',
  'arrow',
  'open',
  'diamond',
  'diamond-filled',
  'circle',
  'crow-one',
  'crow-many',
  'crow-zero-one',
  'crow-zero-many',
  'uml-inheritance',
  'uml-aggregation',
  'uml-composition',
];

export interface ResolvedConnectorGeometry {
  connector: ConnectorNode;
  points: Point[];
  startDir: PortDirection;
  endDir: PortDirection;
  isCurved: boolean;
  /** Cubic bezier control points when `isCurved` is true and no manual waypoints override */
  bezier?: [Point, Point, Point, Point];
}

export function routeDirectionalOrthogonal(
  start: Point,
  end: Point,
  startDir: PortDirection,
  endDir: PortDirection,
  stub = 20
): Point[] {
  if (startDir === 'any' && endDir === 'any') {
    return routeFastElbow(start, end);
  }
  const sv = directionVector(startDir);
  const ev = directionVector(endDir);
  const p1: Point = { x: start.x + sv.x * stub, y: start.y + sv.y * stub };
  const p2: Point = { x: end.x + ev.x * stub, y: end.y + ev.y * stub };

  const raw: Point[] = [start];
  if (sv.x !== 0 || sv.y !== 0) raw.push(p1);

  if (Math.abs(sv.x) === 1 && Math.abs(ev.x) === 1) {
    const midX = Math.round((p1.x + p2.x) / 2);
    raw.push({ x: midX, y: p1.y }, { x: midX, y: p2.y });
  } else if (Math.abs(sv.y) === 1 && Math.abs(ev.y) === 1) {
    const midY = Math.round((p1.y + p2.y) / 2);
    raw.push({ x: p1.x, y: midY }, { x: p2.x, y: midY });
  } else if (Math.abs(sv.x) === 1) {
    raw.push({ x: p2.x, y: p1.y });
  } else {
    raw.push({ x: p1.x, y: p2.y });
  }

  if (ev.x !== 0 || ev.y !== 0) raw.push(p2);
  raw.push(end);

  // Deduplicate & remove collinear points
  const clean: Point[] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.abs(raw[i].x - prev.x) < 0.5 && Math.abs(raw[i].y - prev.y) < 0.5) {
      continue;
    }
    clean.push(raw[i]);
  }
  if (clean.length <= 2) return clean;
  const simplified: Point[] = [clean[0]];
  for (let i = 1; i < clean.length - 1; i++) {
    const a = simplified[simplified.length - 1];
    const b = clean[i];
    const c = clean[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) simplified.push(b);
  }
  simplified.push(clean[clean.length - 1]);
  return simplified;
}

export function computeCurvedControlPoints(
  start: Point,
  end: Point,
  startDir: PortDirection,
  endDir: PortDirection
): [Point, Point, Point, Point] {
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const tension = Math.min(140, Math.max(36, dist * 0.42));
  const sv = directionVector(startDir);
  const ev = directionVector(endDir);

  const cp1: Point =
    sv.x !== 0 || sv.y !== 0
      ? { x: start.x + sv.x * tension, y: start.y + sv.y * tension }
      : { x: start.x + (end.x - start.x) * 0.4, y: start.y };
  const cp2: Point =
    ev.x !== 0 || ev.y !== 0
      ? { x: end.x + ev.x * tension, y: end.y + ev.y * tension }
      : { x: end.x - (end.x - start.x) * 0.4, y: end.y };

  return [start, cp1, cp2, end];
}

export function sampleCubicBezier(
  bezier: [Point, Point, Point, Point],
  steps = 20
): Point[] {
  const [p0, p1, p2, p3] = bezier;
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    pts.push({ x, y });
  }
  return pts;
}

export function resolveConnectorGeometry(
  connector: ConnectorNode,
  shapeMap: Map<string, ShapeNode>,
  routedWaypoints?: Map<string, Point[]>
): ResolvedConnectorGeometry | null {
  // Sequence diagram messages snap horizontally to lifeline stems at `orderY`
  const seqData = getSequenceMessageData(connector);
  if (seqData) {
    const seqPts = computeSequenceMessagePoints(connector, seqData, shapeMap);
    if (seqPts) {
      return {
        connector,
        points: seqPts,
        startDir: 'E',
        endDir: 'W',
        isCurved: false,
      };
    }
  }

  const endpoints = resolveConnectorEndpoints(connector, shapeMap);
  if (!endpoints) return null;

  const { start, end } = endpoints;

  if (connector.routing === 'curved' && connector.waypoints.length === 0) {
    const bezier = computeCurvedControlPoints(
      start.point,
      end.point,
      start.direction,
      end.direction
    );
    return {
      connector,
      points: sampleCubicBezier(bezier, 20),
      startDir: start.direction,
      endDir: end.direction,
      isCurved: true,
      bezier,
    };
  }

  let points: Point[];
  if (connector.waypoints.length > 0) {
    points = [start.point, ...connector.waypoints, end.point];
  } else if (connector.routing === 'straight' || connector.routing === 'free') {
    points = [start.point, end.point];
  } else {
    const cached = routedWaypoints?.get(connector.id);
    const cachedValid =
      cached &&
      cached.length >= 2 &&
      Math.hypot(cached[0].x - start.point.x, cached[0].y - start.point.y) <= 2 &&
      Math.hypot(
        cached[cached.length - 1].x - end.point.x,
        cached[cached.length - 1].y - end.point.y
      ) <= 2;
    points = cachedValid
      ? cached
      : routeDirectionalOrthogonal(
          start.point,
          end.point,
          start.direction,
          end.direction
        );
  }

  return {
    connector,
    points,
    startDir: start.direction,
    endDir: end.direction,
    isCurved: false,
  };
}

export function isConnectorDangling(
  connector: ConnectorNode,
  shapeMap: Map<string, ShapeNode>
): boolean {
  if ((connector.data as Record<string, unknown> | undefined)?.isStandaloneLine) {
    return false;
  }
  const fromDangling =
    connector.from.kind === 'free' || !shapeMap.has(connector.from.shapeId);
  const toDangling =
    connector.to.kind === 'free' || !shapeMap.has(connector.to.shapeId);
  return fromDangling || toDangling;
}

/**
 * Snaps a line endpoint to the nearest angle increment (default 15°) relative to start.
 */
export function snapLineEndPoint(start: Point, end: Point, stepDeg = 15): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return { ...end };
  const stepRad = (stepDeg * Math.PI) / 180;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / stepRad) * stepRad;
  return {
    x: Math.round(start.x + Math.cos(snappedAngle) * len),
    y: Math.round(start.y + Math.sin(snappedAngle) * len),
  };
}

/**
 * Creates a standalone free-standing Line node (straight, arrow, or dashed)
 * that can be moved, resized by endpoints, styled, and is never flagged as dangling.
 */
export function createStandaloneLineNode(
  id: string,
  fromPoint: Point,
  toPoint: Point,
  preset: 'solid' | 'arrow' | 'dashed' = 'solid'
): ConnectorNode {
  return {
    id,
    kind: 'connector',
    parentId: null,
    from: { kind: 'free', point: { x: Math.round(fromPoint.x), y: Math.round(fromPoint.y) } },
    to: { kind: 'free', point: { x: Math.round(toPoint.x), y: Math.round(toPoint.y) } },
    routing: 'straight',
    waypoints: [],
    jumpStyle: 'none',
    style: {
      stroke: '#334155',
      strokeWidth: 2,
      strokeDash: preset === 'dashed' ? 'dashed' : 'solid',
      opacity: 1,
    },
    arrowStart: 'none',
    arrowEnd: preset === 'arrow' ? 'arrow' : 'none',
    labels: [],
    data: {
      isStandaloneLine: true,
      linePreset: preset,
    },
  };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 0.0001) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestPolyline(
  point: Point,
  polyline: Point[],
  tolerance = 7
): boolean {
  for (let i = 1; i < polyline.length; i++) {
    if (distanceToSegment(point, polyline[i - 1], polyline[i]) <= tolerance) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether an axis-aligned / polyline connector path intersects any obstacle AABB
 * (expanded by `padding`). Used so unobstructed orthogonal connectors stay rock-solid
 * without unnecessary 20px A* grid re-snapping during drags.
 */
export function polylineIntersectsObstacles(
  points: Point[],
  obstacles: ReadonlyArray<{ id: string; x: number; y: number; w: number; h: number }>,
  excludeIds: ReadonlySet<string>,
  padding = 4
): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);

    for (let j = 0; j < obstacles.length; j++) {
      const o = obstacles[j];
      if (excludeIds.has(o.id)) continue;
      const ox1 = o.x - padding;
      const oy1 = o.y - padding;
      const ox2 = o.x + o.w + padding;
      const oy2 = o.y + o.h + padding;

      if (maxX < ox1 || minX > ox2 || maxY < oy1 || minY > oy2) continue;
      // For orthogonal segments (horizontal or vertical), AABB overlap is exact!
      if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) {
        return true;
      }
      // Fallback sample check for diagonal segments
      for (let s = 1; s < 8; s++) {
        const t = s / 8;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t;
        if (px >= ox1 && px <= ox2 && py >= oy1 && py <= oy2) return true;
      }
    }
  }
  return false;
}

export interface SegmentMidpoint {
  segmentIndex: number;
  point: Point;
}

export function getConnectorSegmentMidpoints(polyline: Point[]): SegmentMidpoint[] {
  const mids: SegmentMidpoint[] = [];
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 24) continue;
    mids.push({
      segmentIndex: i,
      point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }
  return mids;
}

/**
 * Computes world coordinate along a polyline at normalized ratio `t` in [0, 1].
 */
export function getPointAtRatio(polyline: Point[], tRaw: number): Point {
  if (polyline.length === 0) return { x: 0, y: 0 };
  if (polyline.length === 1) return polyline[0];
  const t = Math.max(0, Math.min(1, tRaw));

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < polyline.length; i++) {
    const len = Math.hypot(
      polyline[i].x - polyline[i - 1].x,
      polyline[i].y - polyline[i - 1].y
    );
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 0.001) return polyline[0];

  const targetDist = totalLen * t;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (acc + len >= targetDist || i === segLens.length - 1) {
      const localT = len > 0.0001 ? (targetDist - acc) / len : 0;
      const a = polyline[i];
      const b = polyline[i + 1];
      return {
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
      };
    }
    acc += len;
  }
  return polyline[polyline.length - 1];
}

/**
 * Projects a world point onto a polyline and returns the normalized distance ratio `t` in [0, 1].
 */
export function getClosestRatioOnPolyline(point: Point, polyline: Point[]): number {
  if (polyline.length < 2) return 0.5;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < polyline.length; i++) {
    const len = Math.hypot(
      polyline[i].x - polyline[i - 1].x,
      polyline[i].y - polyline[i - 1].y
    );
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 0.001) return 0.5;

  let bestDist = Infinity;
  let bestDistAlong = totalLen * 0.5;
  let acc = 0;

  for (let i = 0; i < segLens.length; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const len = segLens[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const localT =
      len2 < 0.0001
        ? 0
        : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
    const px = a.x + localT * dx;
    const py = a.y + localT * dy;
    const d = Math.hypot(point.x - px, point.y - py);
    if (d < bestDist) {
      bestDist = d;
      bestDistAlong = acc + localT * len;
    }
    acc += len;
  }

  return Math.max(0, Math.min(1, bestDistAlong / totalLen));
}

/**
 * Exact segment-segment proper intersection (excluding endpoints).
 */
export function intersectSegments(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point
): Point | null {
  const d1x = a2.x - a1.x;
  const d1y = a2.y - a1.y;
  const d2x = b2.x - b1.x;
  const d2y = b2.y - b1.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-6) return null;

  const t = ((b1.x - a1.x) * d2y - (b1.y - a1.y) * d2x) / denom;
  const u = ((b1.x - a1.x) * d1y - (b1.y - a1.y) * d1x) / denom;

  // Avoid jumping right on vertices/endpoints
  if (t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95) {
    return { x: a1.x + t * d1x, y: a1.y + t * d1y };
  }
  return null;
}

/**
 * Finds jump crossing distances along a segment against earlier connector polylines.
 */
export function findSegmentCrossings(
  segStart: Point,
  segEnd: Point,
  priorPolylines: Point[][]
): Point[] {
  const hits: Point[] = [];
  for (let pIdx = 0; pIdx < priorPolylines.length; pIdx++) {
    const poly = priorPolylines[pIdx];
    for (let j = 1; j < poly.length; j++) {
      const pt = intersectSegments(segStart, segEnd, poly[j - 1], poly[j]);
      if (pt) hits.push(pt);
    }
  }
  if (hits.length > 1) {
    hits.sort(
      (a, b) =>
        Math.hypot(a.x - segStart.x, a.y - segStart.y) -
        Math.hypot(b.x - segStart.x, b.y - segStart.y)
    );
  }
  return hits;
}

/**
 * Draws a polyline with optional bridge/arc or gap jumps at crossing intersections.
 */
export function drawPolylineWithJumps(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  jumpStyle: 'none' | 'arc' | 'gap',
  priorPolylines: Point[][],
  jumpRadius = 6
): void {
  if (points.length < 2) return;
  ctx.beginPath();

  if (jumpStyle === 'none' || priorPolylines.length === 0) {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.stroke();
    return;
  }

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 0.5) continue;

    const crossings = findSegmentCrossings(a, b, priorPolylines);
    if (crossings.length === 0) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      continue;
    }

    const ux = (b.x - a.x) / segLen;
    const uy = (b.y - a.y) / segLen;
    const angle = Math.atan2(uy, ux);
    let cursor = a;

    for (const c of crossings) {
      const distFromCursor = Math.hypot(c.x - cursor.x, c.y - cursor.y);
      const distToEnd = Math.hypot(b.x - c.x, b.y - c.y);
      if (distFromCursor <= jumpRadius || distToEnd <= jumpRadius) continue;

      const before: Point = { x: c.x - ux * jumpRadius, y: c.y - uy * jumpRadius };
      const after: Point = { x: c.x + ux * jumpRadius, y: c.y + uy * jumpRadius };

      ctx.moveTo(cursor.x, cursor.y);
      ctx.lineTo(before.x, before.y);

      if (jumpStyle === 'arc') {
        ctx.arc(c.x, c.y, jumpRadius, angle + Math.PI, angle, false);
      }
      cursor = after;
    }
    ctx.moveTo(cursor.x, cursor.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
}

/**
 * Renders any of the 13 PRD arrow/notation markers at `tip` pointing along `angleRad`.
 */
export function drawArrowMarker(
  ctx: CanvasRenderingContext2D,
  tip: Point,
  angleRad: number,
  marker: string,
  color: string,
  strokeWidth = 1.5,
  size = 10
): void {
  if (!marker || marker === 'none') return;

  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(angleRad);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.setLineDash([]);

  switch (marker) {
    case 'arrow':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size, -size * 0.45);
      ctx.lineTo(-size * 0.8, 0);
      ctx.lineTo(-size, size * 0.45);
      ctx.closePath();
      ctx.fill();
      break;

    case 'open':
      ctx.beginPath();
      ctx.moveTo(-size, -size * 0.45);
      ctx.lineTo(0, 0);
      ctx.lineTo(-size, size * 0.45);
      ctx.stroke();
      break;

    case 'uml-inheritance':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size * 1.1, -size * 0.55);
      ctx.lineTo(-size * 1.1, size * 0.55);
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;

    case 'diamond':
    case 'uml-aggregation':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size * 0.7, -size * 0.45);
      ctx.lineTo(-size * 1.4, 0);
      ctx.lineTo(-size * 0.7, size * 0.45);
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;

    case 'diamond-filled':
    case 'uml-composition':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size * 0.7, -size * 0.45);
      ctx.lineTo(-size * 1.4, 0);
      ctx.lineTo(-size * 0.7, size * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;

    case 'circle':
      ctx.beginPath();
      ctx.arc(-size * 0.45, 0, size * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;

    case 'crow-one':
      ctx.beginPath();
      ctx.moveTo(-size * 0.45, -size * 0.5);
      ctx.lineTo(-size * 0.45, size * 0.5);
      ctx.moveTo(-size * 0.85, -size * 0.5);
      ctx.lineTo(-size * 0.85, size * 0.5);
      ctx.stroke();
      break;

    case 'crow-many':
      ctx.beginPath();
      ctx.moveTo(-size, 0);
      ctx.lineTo(0, -size * 0.55);
      ctx.moveTo(-size, 0);
      ctx.lineTo(0, size * 0.55);
      ctx.moveTo(-size, 0);
      ctx.lineTo(0, 0);
      ctx.stroke();
      break;

    case 'crow-zero-one':
      ctx.beginPath();
      ctx.moveTo(-size * 0.4, -size * 0.5);
      ctx.lineTo(-size * 0.4, size * 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-size * 1.0, 0, size * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;

    case 'crow-zero-many':
      ctx.beginPath();
      ctx.moveTo(-size * 0.85, 0);
      ctx.lineTo(0, -size * 0.55);
      ctx.moveTo(-size * 0.85, 0);
      ctx.lineTo(0, size * 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-size * 1.25, 0, size * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;
  }

  ctx.restore();
}
