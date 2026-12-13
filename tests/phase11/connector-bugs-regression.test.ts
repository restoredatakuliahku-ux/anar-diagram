import { describe, expect, it } from 'vitest';
import {
  createAddNodesCommand,
  useDocumentStore,
} from '@/core/store/useDocumentStore';
import {
  createBlankDocument,
  type ConnectorNode,
  type Point,
} from '@/core/model/types';
import {
  buildFlattenedScene,
  deduplicateDocumentNodes,
} from '@/core/model/sceneHelpers';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import {
  createAddConnectorCommand,
  createUpdateConnectorCommand,
} from '@/core/commands/connectorCommands';
import {
  createGroupNodesCommand,
  createMoveNodesCommand,
  createUngroupNodesCommand,
} from '@/core/commands/nodeCommands';
import { createApplyRelationPresetCommand } from '@/core/commands/domainCommands';
import {
  polylineIntersectsObstacles,
  resolveConnectorGeometry,
  routeDirectionalOrthogonal,
} from '@/engine/connectors/connectorGeometry';

describe('Connector & Relation Preset Regression Suite', () => {
  it('prevents duplicate node IDs on double-add and heals legacy duplicate-ID documents', () => {
    const store = useDocumentStore.getState();
    store.replaceDocument(createBlankDocument('Dedup Test'));

    const s1 = createShapeNodeFromDefinition('process', 'dup-shape-1', 100, 100);
    const s2 = createShapeNodeFromDefinition('process', 'dup-shape-2', 300, 100);
    const conn: ConnectorNode = {
      id: 'dup-conn-1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 'dup-shape-1', portId: 'e' },
      to: { kind: 'port', shapeId: 'dup-shape-2', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [{ id: 'l1', text: 'Ya', t: 0.5, background: true }],
    };

    // Simulate React 18 StrictMode dispatching the same seed twice
    store.dispatch(createAddNodesCommand([s1, s2, conn], 'Seed 1'));
    store.dispatch(createAddNodesCommand([s1, s2, conn], 'Seed 2'));

    const scene = buildFlattenedScene(useDocumentStore.getState().document);
    expect(scene.shapes).toHaveLength(2);
    expect(scene.connectors).toHaveLength(1);

    // Simulate opening an older corrupted autosave with duplicate IDs
    const corrupted = structuredClone(useDocumentStore.getState().document);
    corrupted.pages[0].layers[0].nodes.push(structuredClone(s1), structuredClone(conn));
    expect(corrupted.pages[0].layers[0].nodes).toHaveLength(5);

    const healed = deduplicateDocumentNodes(corrupted);
    expect(healed.pages[0].layers[0].nodes).toHaveLength(3);

    store.replaceDocument(corrupted);
    const healedScene = buildFlattenedScene(useDocumentStore.getState().document);
    expect(healedScene.shapes).toHaveLength(2);
    expect(healedScene.connectors).toHaveLength(1);
  });

  it('ignores stale worker routedWaypoints when endpoints move after shape drag', () => {
    const s1 = createShapeNodeFromDefinition('decision', 's-1', 200, 160);
    const s2 = createShapeNodeFromDefinition('process', 's-2', 500, 320);
    const shapeMap = new Map([
      [s1.id, s1],
      [s2.id, s2],
    ]);

    const conn: ConnectorNode = {
      id: 'c-stale',
      kind: 'connector',
      from: { kind: 'port', shapeId: s1.id, portId: 'e' },
      to: { kind: 'port', shapeId: s2.id, portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [],
    };

    // Stale worker path pointing to old s2 Y=160 instead of moved Y=320
    const staleMap = new Map<string, Point[]>([
      [
        'c-stale',
        [
          { x: s1.x + s1.w, y: s1.y + s1.h / 2 },
          { x: 380, y: 160 },
          { x: 440, y: 160 },
        ],
      ],
    ]);

    const resolved = resolveConnectorGeometry(conn, shapeMap, staleMap);
    expect(resolved).not.toBeNull();
    const lastPt = resolved!.points[resolved!.points.length - 1];
    expect(lastPt.y).toBeCloseTo(s2.y + s2.h / 2, 1);
  });

  it('clears manual waypoints on routing mode switch and preserves custom label t on relation presets', () => {
    const store = useDocumentStore.getState();
    store.replaceDocument(createBlankDocument('Preset & Routing Test'));

    const conn: ConnectorNode = {
      id: 'c-route',
      kind: 'connector',
      from: { kind: 'free', point: { x: 40, y: 40 } },
      to: { kind: 'free', point: { x: 260, y: 180 } },
      routing: 'orthogonal',
      waypoints: [{ x: 150, y: 40 }, { x: 150, y: 180 }],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [{ id: 'lbl-custom', text: 'Ya', t: 0.68, background: true }],
    };

    store.dispatch(createAddConnectorCommand(conn));

    // Apply UML/ERD multiplicity preset -> must preserve custom center label position t=0.68
    store.dispatch(
      createApplyRelationPresetCommand('c-route', {
        arrowStart: 'crow-one',
        arrowEnd: 'crow-many',
        strokeDash: 'solid',
        fromMultiplicity: '1',
        toMultiplicity: '0..*',
      })
    );
    const afterPreset = buildFlattenedScene(useDocumentStore.getState().document).connectors[0];
    const center = afterPreset.labels?.find((l) => l.t > 0.25 && l.t < 0.75);
    expect(center?.text).toBe('Ya');
    expect(center?.t).toBeCloseTo(0.68, 2);
    expect(afterPreset.labels?.some((l) => l.text === '1' && l.t <= 0.25)).toBe(true);
    expect(afterPreset.labels?.some((l) => l.text === '0..*' && l.t >= 0.75)).toBe(true);

    // Switch routing from orthogonal (with waypoints) -> straight -> clears waypoints cleanly
    store.dispatch(createUpdateConnectorCommand('c-route', { routing: 'straight' }));
    const afterStraight = buildFlattenedScene(useDocumentStore.getState().document).connectors[0];
    expect(afterStraight.routing).toBe('straight');
    expect(afterStraight.waypoints).toHaveLength(0);

    // 1-step Undo restores both orthogonal routing AND previous waypoints
    store.undo();
    const afterUndo = buildFlattenedScene(useDocumentStore.getState().document).connectors[0];
    expect(afterUndo.routing).toBe('orthogonal');
    expect(afterUndo.waypoints).toHaveLength(2);
  });

  it('rigidly moves internal connector waypoints and free endpoints with grouped shapes and prevents duplicate groups', () => {
    const store = useDocumentStore.getState();
    store.replaceDocument(createBlankDocument('Group Motion Test'));

    const s1 = createShapeNodeFromDefinition('process', 'g-s1', 100, 100);
    const s2 = createShapeNodeFromDefinition('process', 'g-s2', 360, 100);
    const connWithWaypoints: ConnectorNode = {
      id: 'g-c1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 'g-s1', portId: 'e' },
      to: { kind: 'port', shapeId: 'g-s2', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [{ x: 230, y: 60 }, { x: 230, y: 140 }],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [],
    };
    const freeConn: ConnectorNode = {
      id: 'g-c2',
      kind: 'connector',
      from: { kind: 'free', point: { x: 100, y: 200 } },
      to: { kind: 'free', point: { x: 260, y: 200 } },
      routing: 'straight',
      waypoints: [],
      jumpStyle: 'none',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [],
    };

    store.dispatch(createAddNodesCommand([s1, s2, connWithWaypoints, freeConn], 'Add nodes'));

    // Group shapes + free connector (internal connWithWaypoints is auto-included!)
    store.dispatch(createGroupNodesCommand(['g-s1', 'g-s2', 'g-c2'], 'grp-1'));
    // Pressing Ctrl+G again on the same set must NOT create a duplicate group
    store.dispatch(createGroupNodesCommand(['g-s1', 'g-s2', 'g-c2', 'g-c1'], 'grp-dup'));

    const groupedScene = buildFlattenedScene(useDocumentStore.getState().document);
    expect(groupedScene.groups).toHaveLength(1);
    expect(groupedScene.groups[0].childIds).toEqual(
      expect.arrayContaining(['g-s1', 'g-s2', 'g-c1', 'g-c2'])
    );

    // Move group by (+75, +40)
    store.dispatch(createMoveNodesCommand(['g-s1', 'g-s2', 'g-c1', 'g-c2'], 75, 40));

    const movedScene = buildFlattenedScene(useDocumentStore.getState().document);
    const movedC1 = movedScene.connectors.find((c) => c.id === 'g-c1')!;
    const movedC2 = movedScene.connectors.find((c) => c.id === 'g-c2')!;
    expect(movedC1.waypoints).toEqual([
      { x: 305, y: 100 },
      { x: 305, y: 180 },
    ]);
    expect(movedC2.from.kind === 'free' && movedC2.from.point).toEqual({ x: 175, y: 240 });
    expect(movedC2.to.kind === 'free' && movedC2.to.point).toEqual({ x: 335, y: 240 });

    // Undo restores shapes AND connector waypoints/free endpoints together
    store.undo();
    const revertedC1 = buildFlattenedScene(useDocumentStore.getState().document).connectors.find(
      (c) => c.id === 'g-c1'
    )!;
    expect(revertedC1.waypoints).toEqual([
      { x: 230, y: 60 },
      { x: 230, y: 140 },
    ]);

    // Ungroup removes group cleanly
    store.dispatch(createUngroupNodesCommand(['g-s1']));
    expect(buildFlattenedScene(useDocumentStore.getState().document).groups).toHaveLength(0);
  });

  it('detects obstacle collisions accurately so unobstructed orthogonal connectors do not wobble on grid drag', () => {
    const direct = routeDirectionalOrthogonal(
      { x: 160, y: 100 },
      { x: 320, y: 100 },
      'E',
      'W'
    );
    const farObstacle = [{ id: 'o-far', x: 200, y: 260, w: 100, h: 60 }];
    expect(polylineIntersectsObstacles(direct, farObstacle, new Set(), 6)).toBe(false);

    const blockingObstacle = [{ id: 'o-mid', x: 210, y: 70, w: 60, h: 60 }];
    expect(polylineIntersectsObstacles(direct, blockingObstacle, new Set(), 6)).toBe(true);
    expect(polylineIntersectsObstacles(direct, blockingObstacle, new Set(['o-mid']), 6)).toBe(
      false
    );
  });
});
