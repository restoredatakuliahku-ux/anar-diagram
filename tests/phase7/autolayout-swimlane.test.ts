import { describe, expect, it } from 'vitest';
import {
  computeAutoLayoutPositions,
  createAutoLayoutCommand,
  createAutoTidyConnectorsCommand,
  type AutoLayoutAlgorithm,
} from '@/engine/layout/autoLayout';
import {
  computeSwimlaneDimensions,
  createDefaultSwimlaneData,
  createUpdateSwimlaneCommand,
  getSwimlaneData,
} from '@/engine/domains/swimlane';
import {
  CONTAINER_DEFINITIONS,
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  getShapeDefinition,
  getShapesByCategory,
  registerCustomShape,
  SHAPE_DEFINITIONS,
} from '@/engine/shapes/shapeRegistry';
import {
  createBlankDocument,
  type ConnectorNode,
  type ContainerNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createAddContainerCommand } from '@/core/commands/domainCommands';
import { exportPageToSvg } from '@/engine/export/svgExporter';

function makeGraph(): { shapes: ShapeNode[]; connectors: ConnectorNode[] } {
  const s1 = createShapeNodeFromDefinition('terminator', 's1', 400, 350);
  const s2 = createShapeNodeFromDefinition('process', 's2', 120, 420);
  const s3 = createShapeNodeFromDefinition('decision', 's3', 280, 120);
  const s4 = createShapeNodeFromDefinition('database', 's4', 600, 180);
  // Disconnected node
  const s5 = createShapeNodeFromDefinition('cloud', 's5', 50, 50);

  const connectors: ConnectorNode[] = [
    {
      id: 'c1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's1', portId: 'e' },
      to: { kind: 'port', shapeId: 's2', portId: 'w' },
      routing: 'straight',
      waypoints: [{ x: 250, y: 20 }],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    },
    {
      id: 'c2',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's2', portId: 'e' },
      to: { kind: 'port', shapeId: 's3', portId: 'w' },
      routing: 'curved',
      waypoints: [{ x: 180, y: 310 }],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    },
    // Back-edge creating a cycle (s3 -> s1) plus branch (s3 -> s4)
    {
      id: 'c3',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's3', portId: 'n' },
      to: { kind: 'port', shapeId: 's1', portId: 's' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'dashed' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    },
    {
      id: 'c4',
      kind: 'connector',
      from: { kind: 'port', shapeId: 's3', portId: 'e' },
      to: { kind: 'port', shapeId: 's4', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [],
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
    },
  ];

  return { shapes: [s1, s2, s3, s4, s5], connectors };
}

describe('Phase 7 Gate — Auto-Layout (6 modes), Auto-Tidy, Full Swimlane & Extended Packs', () => {
  it('computes finite non-NaN coordinates for all 6 Auto-Layout modes on cyclic + disconnected graphs', () => {
    const { shapes, connectors } = makeGraph();
    const algorithms: AutoLayoutAlgorithm[] = [
      'hierarchical-tb',
      'hierarchical-lr',
      'tree',
      'radial',
      'organic',
      'grid',
    ];

    for (const algorithm of algorithms) {
      const positions = computeAutoLayoutPositions(shapes, connectors, { algorithm });
      expect(positions.size).toBe(shapes.length);
      for (const s of shapes) {
        const pt = positions.get(s.id);
        expect(pt).toBeDefined();
        expect(Number.isFinite(pt!.x)).toBe(true);
        expect(Number.isFinite(pt!.y)).toBe(true);
      }
    }
  });

  it('executes Auto-Layout and Auto-Tidy Connectors with 100% 1-step Undo/Redo reversibility', () => {
    const { shapes, connectors } = makeGraph();
    let doc = createBlankDocument('Layout Undo Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const seeded = executeCommand(
      doc,
      history,
      createAddNodesCommand([...shapes, ...connectors], 'Seed'),
      1000
    );
    doc = seeded.document;
    history = seeded.history;

    const beforeLayout = structuredClone(doc);

    // Run hierarchical-lr layout
    const laidOut = executeCommand(
      doc,
      history,
      createAutoLayoutCommand('hierarchical-lr'),
      2000
    );
    const movedS1 = laidOut.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's1'
    ) as ShapeNode;
    const origS1 = beforeLayout.pages[0].layers[0].nodes.find(
      (n) => n.id === 's1'
    ) as ShapeNode;
    expect(movedS1.x !== origS1.x || movedS1.y !== origS1.y).toBe(true);

    // Undo restores exact pre-layout snapshot
    const undoneLayout = undoHistory(laidOut.document, laidOut.history);
    expect(undoneLayout.document).toEqual(beforeLayout);

    // Redo then Auto-Tidy connectors
    const redoneLayout = redoHistory(undoneLayout.document, undoneLayout.history);
    const beforeTidy = structuredClone(redoneLayout.document);

    const tidied = executeCommand(
      redoneLayout.document,
      redoneLayout.history,
      createAutoTidyConnectorsCommand(),
      3000
    );
    const c1After = tidied.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'c1'
    ) as ConnectorNode;
    expect(c1After.routing).toBe('orthogonal');
    expect(c1After.waypoints).toHaveLength(0);

    const undoneTidy = undoHistory(tidied.document, tidied.history);
    expect(undoneTidy.document).toEqual(beforeTidy);
  });

  it('supports Full Swimlane add/rename/orientation flip, auto-resize, Undo/Redo & SVG export', () => {
    let doc = createBlankDocument('Swimlane Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const laneContainer = createContainerNodeFromDefinition('swimlane', 'sw-1', 420, 260);
    const added = executeCommand(
      doc,
      history,
      createAddContainerCommand(laneContainer),
      1000
    );
    doc = added.document;
    history = added.history;

    const initialData = getSwimlaneData(laneContainer);
    expect(initialData?.lanes).toHaveLength(3);

    // Add 4th lane and flip orientation to vertical
    const nextData = {
      ...createDefaultSwimlaneData('vertical'),
      lanes: [
        ...initialData!.lanes,
        { id: 'lane-4', title: 'Audit', size: 150, tint: 'rgba(245, 158, 11, 0.04)' },
      ],
    };
    const expectedDims = computeSwimlaneDimensions(nextData, laneContainer.w, laneContainer.h);

    const beforeUpdate = structuredClone(doc);
    const updated = executeCommand(
      doc,
      history,
      createUpdateSwimlaneCommand('sw-1', nextData),
      2000
    );
    const updatedNode = updated.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'sw-1'
    ) as ContainerNode;
    expect(updatedNode.w).toBe(expectedDims.w);
    expect(updatedNode.h).toBe(expectedDims.h);
    expect(getSwimlaneData(updatedNode)?.orientation).toBe('vertical');
    expect(getSwimlaneData(updatedNode)?.lanes).toHaveLength(4);

    // SVG export renders all 4 lane headers cleanly
    const svg = exportPageToSvg(updated.document, updated.document.pages[0]);
    expect(svg).toContain('Pelanggan');
    expect(svg).toContain('Audit');

    // Undo restores exact original swimlane
    const undone = undoHistory(updated.document, updated.history);
    expect(undone.document).toEqual(beforeUpdate);
  });

  it('registers BPMN 2.0, C4/Cloud, UML-extended, Wireframe packs (57+ shapes, 6 containers) and custom shape registration', () => {
    expect(getShapesByCategory('bpmn').length).toBeGreaterThanOrEqual(5);
    expect(getShapesByCategory('c4-cloud').length).toBeGreaterThanOrEqual(4);
    expect(getShapesByCategory('wireframe').length).toBeGreaterThanOrEqual(3);
    expect(getShapesByCategory('uml').length).toBeGreaterThanOrEqual(13);
    expect(SHAPE_DEFINITIONS.length).toBeGreaterThanOrEqual(57);
    expect(CONTAINER_DEFINITIONS.length).toBeGreaterThanOrEqual(6);

    // Verify every registered shape produces non-empty SVG Path IR
    for (const def of SHAPE_DEFINITIONS) {
      const ir = def.buildIR(def.defaultW, def.defaultH, def.defaultStyle.cornerRadius);
      expect(ir.outline.length).toBeGreaterThan(0);
    }

    // Dynamic custom shape registration (v1.2 Custom Shape & Port Editor)
    registerCustomShape({
      type: 'custom-test-badge',
      category: 'general',
      labelId: 'Test Badge',
      labelEn: 'Test Badge',
      defaultW: 110,
      defaultH: 80,
      defaultText: 'Badge',
      defaultStyle: {
        fill: '#EEF0FF',
        fillType: 'solid',
        stroke: '#4F46E5',
        strokeWidth: 1.5,
        strokeDash: 'solid',
        opacity: 1,
      },
      createPorts: () => [
        { id: 'cp-1', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
        { id: 'cp-2', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
      ],
      buildIR: () => ({ outline: 'M -50 -35 H 50 V 35 H -50 Z' }),
    });

    const resolved = getShapeDefinition('custom-test-badge');
    expect(resolved.type).toBe('custom-test-badge');
    const instance = createShapeNodeFromDefinition('custom-test-badge', 'cs-1', 200, 200);
    expect(instance.ports).toHaveLength(2);
    expect(instance.ports[0].id).toBe('cp-1');
  });
});
