import type { ConnectorNode, Point, ShapeNode } from '@/core/model/types';
import { resolveConnectorEndpoints } from '@/engine/connectors/portGeometry';
import {
  polylineIntersectsObstacles,
  routeDirectionalOrthogonal,
} from '@/engine/connectors/connectorGeometry';
import {
  routeBatch,
  type ObstacleRect,
  type RouteRequestItem,
} from '@/engine/router/orthogonalRouter';

/**
 * Synchronously computes Tier-2 obstacle-avoiding orthogonal waypoints for export
 * (SVG, PNG/JPG, Vector PDF, and Print) using the exact same A* criteria as the
 * live Canvas 2D Web Worker (`useRoutingWorker.ts`), ensuring 100% path parity.
 */
export function computeExportRoutedWaypoints(
  shapes: ShapeNode[],
  connectors: ConnectorNode[],
  shapeMap: Map<string, ShapeNode>
): Map<string, Point[]> {
  const result = new Map<string, Point[]>();
  const orthogonalConnectors = connectors.filter(
    (c) => c.routing === 'orthogonal' && c.waypoints.length === 0
  );
  if (orthogonalConnectors.length === 0 || orthogonalConnectors.length > 150) {
    return result;
  }

  const obstacles: ObstacleRect[] = shapes.map((s) => ({
    id: s.id,
    x: s.x,
    y: s.y,
    w: s.w,
    h: s.h,
  }));

  const routes: RouteRequestItem[] = [];
  for (const conn of orthogonalConnectors) {
    const eps = resolveConnectorEndpoints(conn, shapeMap);
    if (!eps) continue;
    const exclude: string[] = [];
    if (conn.from.kind !== 'free') exclude.push(conn.from.shapeId);
    if (conn.to.kind !== 'free') exclude.push(conn.to.shapeId);

    const directPath = routeDirectionalOrthogonal(
      eps.start.point,
      eps.end.point,
      eps.start.direction,
      eps.end.direction
    );
    if (!polylineIntersectsObstacles(directPath, obstacles, new Set(exclude), 6)) {
      continue;
    }

    routes.push({
      id: conn.id,
      start: eps.start.point,
      end: eps.end.point,
      excludeObstacleIds: exclude,
    });
  }

  if (routes.length === 0) return result;

  const batch = routeBatch({
    revision: 1,
    cellSize: 20,
    padding: 8,
    obstacles,
    routes,
  });

  for (const item of batch.results) {
    result.set(item.id, item.points);
  }
  return result;
}
