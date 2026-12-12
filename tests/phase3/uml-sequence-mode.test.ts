import { describe, expect, it } from 'vitest';
import {
  computeSequenceActivations,
  getOrderedSequenceMessages,
} from '@/engine/domains/umlSequence';
import { resolveConnectorGeometry } from '@/engine/connectors/connectorGeometry';
import {
  createShapeNodeFromDefinition,
  getDiagramModeConfig,
} from '@/engine/shapes/shapeRegistry';
import {
  createBlankDocument,
  type ConnectorNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createAddConnectorCommand } from '@/core/commands/connectorCommands';
import {
  createSetDiagramModeCommand,
  createUpdateSequenceMessageCommand,
} from '@/core/commands/domainCommands';

describe('Phase 3 Gate — UML Sequence Smart Engine & Diagram Modes', () => {
  it('orders messages vertically, snaps to lifeline stems, derives activation bars, and auto-extends lifelines in 1 undo step', () => {
    let doc = createBlankDocument('Sequence Flow');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const client = createShapeNodeFromDefinition('uml-actor-lifeline', 'life-client', 140, 220);
    client.y = 60;
    client.h = 300;
    const api = createShapeNodeFromDefinition('uml-lifeline', 'life-api', 380, 220);
    api.y = 60;
    api.h = 300;

    let res = executeCommand(doc, history, createAddNodesCommand([client, api]), 1000);

    const msgCall: ConnectorNode = {
      id: 'm-call',
      kind: 'connector',
      from: { kind: 'floating', shapeId: 'life-client' },
      to: { kind: 'floating', shapeId: 'life-api' },
      routing: 'straight',
      waypoints: [],
      style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [{ id: 'l1', text: 'POST /orders', t: 0.5, background: true }],
      data: { domain: 'uml-sequence', messageKind: 'sync', orderY: 160 },
    };

    const msgSelf: ConnectorNode = {
      id: 'm-self',
      kind: 'connector',
      from: { kind: 'floating', shapeId: 'life-api' },
      to: { kind: 'floating', shapeId: 'life-api' },
      routing: 'straight',
      waypoints: [],
      style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [{ id: 'l2', text: 'validate()', t: 0.5, background: true }],
      data: { domain: 'uml-sequence', messageKind: 'self', orderY: 200 },
    };

    const msgReturn: ConnectorNode = {
      id: 'm-ret',
      kind: 'connector',
      from: { kind: 'floating', shapeId: 'life-api' },
      to: { kind: 'floating', shapeId: 'life-client' },
      routing: 'straight',
      waypoints: [],
      style: { stroke: '#4F46E5', strokeWidth: 1.5, strokeDash: 'dashed' },
      arrowStart: 'none',
      arrowEnd: 'open',
      labels: [{ id: 'l3', text: '201 Created', t: 0.5, background: true }],
      data: { domain: 'uml-sequence', messageKind: 'return', orderY: 260 },
    };

    // Add out of order to verify auto-sorting by orderY
    res = executeCommand(res.document, res.history, createAddConnectorCommand(msgReturn), 2000);
    res = executeCommand(res.document, res.history, createAddConnectorCommand(msgCall), 2100);
    res = executeCommand(res.document, res.history, createAddConnectorCommand(msgSelf), 2200);

    const nodes = res.document.pages[0].layers[0].nodes;
    const shapes = nodes.filter((n): n is ShapeNode => n.kind === 'shape');
    const connectors = nodes.filter((n): n is ConnectorNode => n.kind === 'connector');
    const shapeMap = new Map(shapes.map((s) => [s.id, s]));

    // Messages auto-ordered top to bottom
    const ordered = getOrderedSequenceMessages(connectors);
    expect(ordered.map((o) => o.connector.id)).toEqual(['m-call', 'm-self', 'm-ret']);

    // Horizontal snap to lifeline stems & 4-point loopback for self-message
    const callGeo = resolveConnectorGeometry(msgCall, shapeMap)!;
    expect(callGeo.points).toEqual([
      { x: client.x + client.w / 2, y: 160 },
      { x: api.x + api.w / 2, y: 160 },
    ]);
    const selfGeo = resolveConnectorGeometry(msgSelf, shapeMap)!;
    expect(selfGeo.points).toHaveLength(4);

    // Dynamic activation bars follow sync -> return + self-message
    const activations = computeSequenceActivations(shapes, connectors);
    expect(activations).toHaveLength(2);
    const mainBar = activations.find((a) => a.startY === 160);
    expect(mainBar?.endY).toBe(260);

    // Move return message down to Y=480 -> lifelines auto-extend past 480+50 in 1 composite undo step!
    const movedDown = executeCommand(
      res.document,
      res.history,
      createUpdateSequenceMessageCommand('m-ret', { orderY: 480 }),
      3000
    );
    const apiExtended = movedDown.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'life-api'
    ) as ShapeNode;
    expect(apiExtended.y + apiExtended.h).toBeGreaterThanOrEqual(530);

    // 1-step Undo restores BOTH message orderY AND original lifeline height (300)
    const undone = undoHistory(movedDown.document, movedDown.history);
    const apiRestored = undone.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'life-api'
    ) as ShapeNode;
    expect(apiRestored.h).toBe(300);
  });

  it('switches Diagram Mode and prioritizes matching library categories & connector presets', () => {
    const doc = createBlankDocument('Mode Test');
    const hist: HistoryState = { past: [], future: [], maxSteps: 200 };

    const erdRes = executeCommand(doc, hist, createSetDiagramModeCommand('erd'), 1000);
    expect(erdRes.document.diagramMode).toBe('erd');
    const erdCfg = getDiagramModeConfig(erdRes.document.diagramMode);
    expect(erdCfg.priorityCategories[0]).toBe('erd');
    expect(erdCfg.defaultConnector.arrowEnd).toBe('crow-many');

    const umlCfg = getDiagramModeConfig('uml-class');
    expect(umlCfg.priorityCategories[0]).toBe('uml');
    expect(umlCfg.defaultConnector.arrowEnd).toBe('uml-inheritance');
  });
});
