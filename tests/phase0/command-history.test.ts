import { describe, expect, it } from 'vitest';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import {
  createBlankDocument,
  createDefaultPorts,
  type ShapeNode,
} from '@/core/model/types';
import {
  createAddNodesCommand,
  createMoveShapeCommand,
} from '@/core/store/useDocumentStore';

function makeShape(id: string, x = 0, y = 0): ShapeNode {
  return {
    id,
    kind: 'shape',
    shapeType: 'process',
    x,
    y,
    w: 100,
    h: 50,
    rotation: 0,
    style: { stroke: '#4F46E5', strokeWidth: 1.5 },
    ports: createDefaultPorts(),
  };
}

describe('Phase 0 Gate — Command Pattern & Immer History', () => {
  it('supports reversible do -> undo -> redo without mutating snapshots', () => {
    const doc0 = createBlankDocument('Undo Test');
    const hist0: HistoryState = { past: [], future: [], maxSteps: 200 };

    const step1 = executeCommand(
      doc0,
      hist0,
      createAddNodesCommand([makeShape('s1', 10, 20)], 'Add s1'),
      1000
    );
    expect(doc0.pages[0].layers[0].nodes).toHaveLength(0);
    expect(step1.document.pages[0].layers[0].nodes).toHaveLength(1);

    const undone = undoHistory(step1.document, step1.history);
    expect(undone.document.pages[0].layers[0].nodes).toHaveLength(0);
    expect(undone.history.future).toHaveLength(1);

    const redone = redoHistory(undone.document, undone.history);
    expect(redone.document.pages[0].layers[0].nodes).toHaveLength(1);
    expect(redone.document.pages[0].layers[0].nodes[0].id).toBe('s1');
  });

  it('coalesces drag moves sharing a coalesceKey into a single undo entry', () => {
    const base = createBlankDocument('Coalesce Test');
    const hist0: HistoryState = { past: [], future: [], maxSteps: 200 };
    const added = executeCommand(
      base,
      hist0,
      createAddNodesCommand([makeShape('s1', 0, 0)]),
      1000
    );

    const m1 = executeCommand(
      added.document,
      added.history,
      createMoveShapeCommand('s1', 5, 10, 'drag-1'),
      1100
    );
    const m2 = executeCommand(
      m1.document,
      m1.history,
      createMoveShapeCommand('s1', 15, 20, 'drag-1'),
      1200
    );

    expect(m2.history.past).toHaveLength(2); // add + single coalesced drag
    const movedNode = m2.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(movedNode.x).toBe(20);
    expect(movedNode.y).toBe(30);

    const undone = undoHistory(m2.document, m2.history);
    const revertedNode = undone.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(revertedNode.x).toBe(0);
    expect(revertedNode.y).toBe(0);
  });

  it('enforces maxSteps cap on undo history', () => {
    let doc = createBlankDocument('Cap Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 5 };
    for (let i = 0; i < 10; i++) {
      const res = executeCommand(
        doc,
        history,
        createAddNodesCommand([makeShape(`s-${i}`)]),
        1000 + i * 1000
      );
      doc = res.document;
      history = res.history;
    }
    expect(history.past).toHaveLength(5);
  });
});
