import type {
  ConnectorEndpoint,
  ConnectorNode,
  Point,
  Port,
  PortDirection,
  ShapeNode,
} from '@/core/model/types';
import { getShapeCenter, rotatePointAround } from '@/engine/geometry/geometry';

export interface ResolvedEndpoint {
  point: Point;
  direction: PortDirection;
}

export interface QuickCreateHandle {
  direction: 'N' | 'E' | 'S' | 'W';
  point: Point;
}

export function getPortWorldPosition(shape: ShapeNode, port: Port): Point {
  const nx = shape.flipX ? 1 - port.nx : port.nx;
  const ny = shape.flipY ? 1 - port.ny : port.ny;
  const local: Point = {
    x: shape.x + shape.w * nx,
    y: shape.y + shape.h * ny,
  };
  if (!shape.rotation) return local;
  return rotatePointAround(local, getShapeCenter(shape), shape.rotation);
}

export function getPortWorldDirection(shape: ShapeNode, port: Port): PortDirection {
  if (port.direction === 'any') return 'any';
  const order: Array<'N' | 'E' | 'S' | 'W'> = ['N', 'E', 'S', 'W'];
  let dir = port.direction;
  if (shape.flipX) {
    if (dir === 'E') dir = 'W';
    else if (dir === 'W') dir = 'E';
  }
  if (shape.flipY) {
    if (dir === 'N') dir = 'S';
    else if (dir === 'S') dir = 'N';
  }
  const quarterTurns = Math.round(shape.rotation / 90) % 4;
  const idx = (order.indexOf(dir) + quarterTurns + 4) % 4;
  return order[idx];
}

/**
 * Computes the boundary intersection point for a floating connector attached to `shape`
 * heading toward `towardPoint`.
 */
export function getFloatingEdgePoint(
  shape: ShapeNode,
  towardPoint: Point
): ResolvedEndpoint {
  const center = getShapeCenter(shape);
  const localTarget = rotatePointAround(towardPoint, center, -shape.rotation);
  const dx = localTarget.x - center.x;
  const dy = localTarget.y - center.y;

  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return {
      point: rotatePointAround({ x: shape.x + shape.w, y: center.y }, center, shape.rotation),
      direction: 'E',
    };
  }

  const hw = Math.max(1, shape.w / 2);
  const hh = Math.max(1, shape.h / 2);
  let lx = center.x;
  let ly = center.y;

  if (shape.shapeType === 'ellipse' || shape.shapeType === 'router') {
    const scale = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
    lx = center.x + dx * scale;
    ly = center.y + dy * scale;
  } else if (shape.shapeType === 'diamond' || shape.shapeType === 'decision') {
    const scale = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    lx = center.x + dx * scale;
    ly = center.y + dy * scale;
  } else {
    const tx = Math.abs(dx) > 0.0001 ? hw / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 0.0001 ? hh / Math.abs(dy) : Infinity;
    const t = Math.min(tx, ty);
    lx = center.x + dx * t;
    ly = center.y + dy * t;
  }

  const dominantDir: 'N' | 'E' | 'S' | 'W' =
    Math.abs(dx / hw) >= Math.abs(dy / hh)
      ? dx >= 0
        ? 'E'
        : 'W'
      : dy >= 0
        ? 'S'
        : 'N';

  return {
    point: rotatePointAround({ x: lx, y: ly }, center, shape.rotation),
    direction: getPortWorldDirection(shape, {
      id: 'float',
      nx: 0.5,
      ny: 0.5,
      direction: dominantDir,
    }),
  };
}

function getEndpointReferencePoint(
  endpoint: ConnectorEndpoint,
  shapeMap: Map<string, ShapeNode>
): Point | null {
  if (endpoint.kind === 'free') return endpoint.point;
  const shape = shapeMap.get(endpoint.shapeId);
  if (!shape) return null;
  if (endpoint.kind === 'port') {
    const port = shape.ports.find((p) => p.id === endpoint.portId);
    if (port) return getPortWorldPosition(shape, port);
  }
  return getShapeCenter(shape);
}

export function resolveConnectorEndpoints(
  connector: ConnectorNode,
  shapeMap: Map<string, ShapeNode>
): { start: ResolvedEndpoint; end: ResolvedEndpoint } | null {
  const fromRef = getEndpointReferencePoint(connector.from, shapeMap);
  const toRef = getEndpointReferencePoint(connector.to, shapeMap);
  if (!fromRef || !toRef) return null;

  const resolveOne = (
    ep: ConnectorEndpoint,
    otherPoint: Point
  ): ResolvedEndpoint | null => {
    if (ep.kind === 'free') {
      return { point: ep.point, direction: 'any' };
    }
    const shape = shapeMap.get(ep.shapeId);
    if (!shape) return null;
    if (ep.kind === 'floating') {
      return getFloatingEdgePoint(shape, otherPoint);
    }
    const port = shape.ports.find((p) => p.id === ep.portId);
    if (!port) return getFloatingEdgePoint(shape, otherPoint);
    return {
      point: getPortWorldPosition(shape, port),
      direction: getPortWorldDirection(shape, port),
    };
  };

  const start = resolveOne(connector.from, toRef);
  const end = resolveOne(connector.to, fromRef);
  if (!start || !end) return null;
  return { start, end };
}

export function countPortConnections(
  connectors: ConnectorNode[],
  shapeId: string,
  portId: string,
  ignoreConnectorId?: string
): number {
  let count = 0;
  for (let i = 0; i < connectors.length; i++) {
    const c = connectors[i];
    if (c.id === ignoreConnectorId) continue;
    if (
      c.from.kind === 'port' &&
      c.from.shapeId === shapeId &&
      c.from.portId === portId
    ) {
      count++;
    }
    if (
      c.to.kind === 'port' &&
      c.to.shapeId === shapeId &&
      c.to.portId === portId
    ) {
      count++;
    }
  }
  return count;
}

export function canConnectToPort(
  connectors: ConnectorNode[],
  shape: ShapeNode,
  portId: string,
  ignoreConnectorId?: string
): boolean {
  const port = shape.ports.find((p) => p.id === portId);
  if (!port) return false;
  if (port.maxConnections === undefined || port.maxConnections === null) {
    return true;
  }
  return (
    countPortConnections(connectors, shape.id, portId, ignoreConnectorId) <
    port.maxConnections
  );
}

export function hitTestShapePort(
  worldPoint: Point,
  shape: ShapeNode,
  zoom: number,
  hitRadiusPx = 9
): Port | null {
  const radiusWorld = hitRadiusPx / Math.max(zoom, 0.2);
  const r2 = radiusWorld * radiusWorld;
  let best: Port | null = null;
  let bestDist2 = r2;

  for (const port of shape.ports) {
    const pos = getPortWorldPosition(shape, port);
    const dx = worldPoint.x - pos.x;
    const dy = worldPoint.y - pos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestDist2) {
      bestDist2 = d2;
      best = port;
    }
  }
  return best;
}

export function getQuickCreateHandles(
  shape: ShapeNode,
  zoom: number
): QuickCreateHandle[] {
  const offset = 22 / Math.max(zoom, 0.3);
  const center = getShapeCenter(shape);
  const raw: QuickCreateHandle[] = [
    { direction: 'N', point: { x: center.x, y: shape.y - offset } },
    { direction: 'E', point: { x: shape.x + shape.w + offset, y: center.y } },
    { direction: 'S', point: { x: center.x, y: shape.y + shape.h + offset } },
    { direction: 'W', point: { x: shape.x - offset, y: center.y } },
  ];
  if (!shape.rotation) return raw;
  return raw.map((h) => ({
    direction: h.direction,
    point: rotatePointAround(h.point, center, shape.rotation),
  }));
}

export function hitTestQuickCreateHandle(
  worldPoint: Point,
  shape: ShapeNode,
  zoom: number,
  hitRadiusPx = 9
): 'N' | 'E' | 'S' | 'W' | null {
  const handles = getQuickCreateHandles(shape, zoom);
  const r = hitRadiusPx / Math.max(zoom, 0.25);
  const r2 = r * r;
  for (const h of handles) {
    const dx = worldPoint.x - h.point.x;
    const dy = worldPoint.y - h.point.y;
    if (dx * dx + dy * dy <= r2) return h.direction;
  }
  return null;
}

export function oppositePortId(dir: 'N' | 'E' | 'S' | 'W'): 'n' | 'e' | 's' | 'w' {
  switch (dir) {
    case 'N':
      return 's';
    case 'E':
      return 'w';
    case 'S':
      return 'n';
    case 'W':
      return 'e';
  }
}

export function directionVector(dir: PortDirection): Point {
  switch (dir) {
    case 'N':
      return { x: 0, y: -1 };
    case 'E':
      return { x: 1, y: 0 };
    case 'S':
      return { x: 0, y: 1 };
    case 'W':
      return { x: -1, y: 0 };
    default:
      return { x: 0, y: 0 };
  }
}
