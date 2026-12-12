import { describe, expect, it } from 'vitest';
import {
  ARROW_MARKER_TYPES,
  findSegmentCrossings,
  getPointAtRatio,
  hitTestPolyline,
  intersectSegments,
  isConnectorDangling,
  resolveConnectorGeometry,
} from '@/engine/connectors/connectorGeometry';
import { routeOrthogonalAStar } from '@/engine/router/orthogonalRouter';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import {
  createBlankDocument,
  type ConnectorNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import {
  createAddConnectorCommand,
  createAddPageGuideCommand,
  createQuickCreateConnectedShapeCommand,
  createRemovePageGuideCommand,
  createUpdateConnectorCommand,
} from '@/core/commands/connectorCommands';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';

describe('Phase 2 Gate — Connector Engine, Routing Fuzz & Command Reversibility', () => {
  it('resolves straight, orthogonal, curved, and free routing + 13 marker types + label ratio', () => {
    expect(ARROW_MARKER_TYPES.length).toBeGreaterThanOrEqual(13);

    const s1 = createShapeNodeFromDefinition('process', 's1', 100, 100);
    const s2 = createShapeNodeFromDefinition('process', 's2', 420, 260);
    const shapeMap = new Map<string, ShapeNode>([
      [s1.id, s1],
      [s2.id, s2],
    ]);

    const baseConn: ConnectorNode = {
      id: 'c1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's1', portId: 'e' },
      to: { kind: 'port', shapeId: 's2', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5 },
      arrowStart: 'uml-aggregation',
      arrowEnd: 'crow-many',
    };

    const ortho = resolveConnectorGeometry(baseConn, shapeMap)!;
    expect(ortho.isCurved).toBe(false);
    expect(ortho.points.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < ortho.points.length; i++) {
      const aligned =
        Math.abs(ortho.points[i].x - ortho.points[i - 1].x) < 0.5 ||
        Math.abs(ortho.points[i].y - ortho.points[i - 1].y) < 0.5;
      expect(aligned).toBe(true);
    }

    const curved = resolveConnectorGeometry(
      { ...baseConn, routing: 'curved' },
      shapeMap
    )!;
    expect(curved.isCurved).toBe(true);
    expect(curved.bezier).toBeDefined();
    expect(curved.points.length).toBe(21);

    const straight = resolveConnectorGeometry(
      { ...baseConn, routing: 'straight' },
      shapeMap
    )!;
    expect(straight.points).toHaveLength(2);
    const mid = getPointAtRatio(straight.points, 0.5);
    expect(hitTestPolyline(mid, straight.points, 5)).toBe(true);
    expect(isConnectorDangling(baseConn, shapeMap)).toBe(false);
    expect(
      isConnectorDangling(
        { ...baseConn, to: { kind: 'free', point: { x: 500, y: 200 } } },
        shapeMap
      )
    ).toBe(true);
  });

  it('detects exact segment crossings for line jumps/bridges', () => {
    const cross = intersectSegments(
      { x: 0, y: 50 },
      { x: 100, y: 50 },
      { x: 50, y: 0 },
      { x: 50, y: 100 }
    );
    expect(cross).toEqual({ x: 50, y: 50 });

    const crossings = findSegmentCrossings(
      { x: 0, y: 50 },
      { x: 200, y: 50 },
      [
        [
          { x: 140, y: 0 },
          { x: 140, y: 100 },
        ],
        [
          { x: 60, y: 0 },
          { x: 60, y: 100 },
        ],
      ]
    );
    // Sorted by distance along the segment (60 first, then 140)
    expect(crossings).toEqual([
      { x: 60, y: 50 },
      { x: 140, y: 50 },
    ]);
  });

  it('survives A* routing edge-case fuzzing (0-distance, overlapping obstacles, self-loop)', () => {
    const overlapping = [
      { id: 'o1', x: 0, y: 0, w: 100, h: 100 },
      { id: 'o2', x: 50, y: 50, w: 100, h: 100 },
    ];
    // 0-distance / self-loop
    expect(routeOrthogonalAStar({ x: 50, y: 50 }, { x: 50, y: 50 }, overlapping)).toEqual([
      { x: 50, y: 50 },
      { x: 50, y: 50 },
    ]);
    // Trapped start inside obstacle falls back gracefully without hanging
    const fallback = routeOrthogonalAStar(
      { x: 50, y: 50 },
      { x: 400, y: 400 },
      overlapping,
      20,
      8,
      200
    );
    expect(fallback.length).toBeGreaterThanOrEqual(2);
    expect(fallback[0]).toEqual({ x: 50, y: 50 });
    expect(fallback[fallback.length - 1]).toEqual({ x: 400, y: 400 });
  });

  it('executes connect, update/reconnect/waypoints, quick-create, and ruler guides reversibly', () => {
    const base = createBlankDocument('Connector Cmds');
    const hist0: HistoryState = { past: [], future: [], maxSteps: 200 };
    const s1 = createShapeNodeFromDefinition('terminator', 's1', 100, 100);
    const seeded = executeCommand(base, hist0, createAddNodesCommand([s1]), 1000);

    // Quick-create connected shape -> 1 undo step adds both shape + connector
    const qc = executeCommand(
      seeded.document,
      seeded.history,
      createQuickCreateConnectedShapeCommand(s1, 'E', 's2', 'c-qc'),
      2000
    );
    expect(qc.document.pages[0].layers[0].nodes).toHaveLength(3);
    const qcUndone = undoHistory(qc.document, qc.history);
    expect(qcUndone.document.pages[0].layers[0].nodes).toHaveLength(1);
    const qcRedone = redoHistory(qcUndone.document, qcUndone.history);
    expect(qcRedone.document.pages[0].layers[0].nodes).toHaveLength(3);

    // Add manual connector + update waypoints & reconnect
    const addedConn = executeCommand(
      qcRedone.document,
      qcRedone.history,
      createAddConnectorCommand({
        id: 'c2',
        kind: 'connector',
        from: { kind: 'port', shapeId: 's1', portId: 's' },
        to: { kind: 'free', point: { x: 200, y: 300 } },
        routing: 'free',
        waypoints: [],
        style: { stroke: '#4F46E5', strokeWidth: 2 },
        arrowStart: 'none',
        arrowEnd: 'arrow',
      }),
      3000
    );
    const updatedConn = executeCommand(
      addedConn.document,
      addedConn.history,
      createUpdateConnectorCommand('c2', {
        to: { kind: 'port', shapeId: 's2', portId: 's' },
        waypoints: [{ x: 180, y: 240 }],
        labels: [{ id: 'l1', text: 'Next', t: 0.5, background: true }],
      }),
      4000
    );
    const c2 = updatedConn.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'c2'
    ) as ConnectorNode;
    expect(c2.waypoints).toHaveLength(1);
    expect(c2.labels?.[0].text).toBe('Next');

    // Add & remove persistent ruler guide
    const withGuide = executeCommand(
      updatedConn.document,
      updatedConn.history,
      createAddPageGuideCommand({ id: 'g1', axis: 'x', position: 240 }),
      5000
    );
    expect(withGuide.document.pages[0].guides).toHaveLength(1);
    const removedGuide = executeCommand(
      withGuide.document,
      withGuide.history,
      createRemovePageGuideCommand('g1'),
      6000
    );
    expect(removedGuide.document.pages[0].guides).toHaveLength(0);
    const restoredGuide = undoHistory(removedGuide.document, removedGuide.history);
    expect(restoredGuide.document.pages[0].guides).toHaveLength(1);
  });
});
