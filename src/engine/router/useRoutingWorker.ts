import { useEffect, useRef, useState } from 'react';
import type { FlattenedScene } from '@/core/model/sceneHelpers';
import type { Point } from '@/core/model/types';
import { resolveConnectorEndpoints } from '@/engine/connectors/portGeometry';
import {
  polylineIntersectsObstacles,
  routeDirectionalOrthogonal,
} from '@/engine/connectors/connectorGeometry';
import type {
  ObstacleRect,
  RouteRequestItem,
  WorkerRouteRequest,
  WorkerRouteResponse,
} from '@/engine/router/orthogonalRouter';

/**
 * Tier-2 asynchronous obstacle-avoiding orthogonal routing hook (ADR-0003).
 * Debounces routing requests so dragging stays at 60 FPS via Tier-1 preview,
 * and guards against race conditions using a monotonic `revision` counter.
 */
export function useRoutingWorker(
  scene: FlattenedScene,
  enabled = true
): { routedWaypoints: Map<string, Point[]>; lastRouteMs: number | null } {
  const [routedWaypoints, setRoutedWaypoints] = useState<Map<string, Point[]>>(
    () => new Map()
  );
  const [lastRouteMs, setLastRouteMs] = useState<number | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const revisionRef = useRef(0);

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    const worker = new Worker(
      new URL('./routing.worker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<WorkerRouteResponse>) => {
      const msg = event.data;
      if (msg.revision !== revisionRef.current) return;
      const next = new Map<string, Point[]>();
      for (const item of msg.results) {
        next.set(item.id, item.points);
      }
      setRoutedWaypoints(next);
      setLastRouteMs(msg.durationMs);
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const worker = workerRef.current;
    if (!worker || !enabled) return;

    // Limit heavy A* worker batch on giant 3,000-connector stress fixtures so Tier-1 stays instant
    const orthogonalConnectors = scene.connectors.filter(
      (c) => c.routing === 'orthogonal' && c.waypoints.length === 0
    );
    if (orthogonalConnectors.length === 0 || orthogonalConnectors.length > 150) {
      revisionRef.current += 1;
      setRoutedWaypoints((prev) => (prev.size > 0 ? new Map() : prev));
      return;
    }

    const timer = window.setTimeout(() => {
      const obstacles: ObstacleRect[] = scene.shapes.map((s) => ({
        id: s.id,
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
      }));

      const routes: RouteRequestItem[] = [];
      for (const conn of orthogonalConnectors) {
        const eps = resolveConnectorEndpoints(conn, scene.shapeMap);
        if (!eps) continue;
        const exclude: string[] = [];
        if (conn.from.kind !== 'free') exclude.push(conn.from.shapeId);
        if (conn.to.kind !== 'free') exclude.push(conn.to.shapeId);

        // Only invoke A* grid router when the clean port-aware orthogonal path actually
        // collides with a third-party obstacle shape! This eliminates connector wobble/jumps
        // when dragging grouped or multi-selected shapes across 20px grid boundaries.
        const directPath = routeDirectionalOrthogonal(
          eps.start.point,
          eps.end.point,
          eps.start.direction,
          eps.end.direction
        );
        if (
          !polylineIntersectsObstacles(
            directPath,
            obstacles,
            new Set(exclude),
            6
          )
        ) {
          continue;
        }

        routes.push({
          id: conn.id,
          start: eps.start.point,
          end: eps.end.point,
          excludeObstacleIds: exclude,
        });
      }

      if (routes.length === 0) {
        revisionRef.current += 1;
        setRoutedWaypoints((prev) => (prev.size > 0 ? new Map() : prev));
        return;
      }
      revisionRef.current += 1;
      const req: WorkerRouteRequest = {
        revision: revisionRef.current,
        cellSize: 20,
        padding: 8,
        obstacles,
        routes,
      };
      worker.postMessage(req);
    }, 90);

    return () => window.clearTimeout(timer);
  }, [scene, enabled]);

  return { routedWaypoints, lastRouteMs };
}
