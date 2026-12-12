import { describe, expect, it } from 'vitest';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type DocumentCommand,
  type HistoryState,
} from '@/core/commands/command';
import {
  cloneNodesWithNewIds,
  createAlignNodesCommand,
  createArrangeNodesCommand,
  createDeleteNodesCommand,
  createDistributeNodesCommand,
  createGroupNodesCommand,
  createMoveNodesCommand,
  createPasteStyleCommand,
  createSameSizeNodesCommand,
  createSetNodesHiddenCommand,
  createSetNodesLockedCommand,
  createUngroupNodesCommand,
  createUpdateShapeGeometryCommand,
} from '@/core/commands/nodeCommands';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import {
  createBlankDocument,
  createDefaultPorts,
  type FlowForgeDocument,
  type ShapeNode,
} from '@/core/model/types';
import { expandSelectionWithGroups } from '@/core/model/sceneHelpers';

function makeShape(id: string, x: number, y: number, w = 100, h = 50): ShapeNode {
  return {
    id,
    kind: 'shape',
    shapeType: 'process',
    x,
    y,
    w,
    h,
    rotation: 0,
    style: { fill: '#EEF0FF', fillType: 'solid', stroke: '#4F46E5', strokeWidth: 1.5, cornerRadius: 6 },
    ports: createDefaultPorts(),
  };
}

function assertReversible(
  doc: FlowForgeDocument,
  history: HistoryState,
  command: DocumentCommand
) {
  const before = structuredClone(doc);
  const applied = executeCommand(doc, history, command, 2000);
  const after = structuredClone(applied.document);
  const undone = undoHistory(applied.document, applied.history);
  expect(undone.document).toEqual(before);
  const redone = redoHistory(undone.document, undone.history);
  expect(redone.document).toEqual(after);
  return applied;
}

describe('Phase 1 Gate — Complete Command Reversibility & Transform Correctness', () => {
  it('aligns, distributes, and equalizes sizes reversibly', () => {
    let doc = createBlankDocument('Align Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const seeded = executeCommand(
      doc,
      history,
      createAddNodesCommand([
        makeShape('s1', 0, 10, 80, 40),
        makeShape('s2', 120, 60, 100, 60),
        makeShape('s3', 400, 20, 60, 80),
      ]),
      1000
    );
    doc = seeded.document;
    history = seeded.history;

    // Distribute horizontal
    const dist = assertReversible(
      doc,
      history,
      createDistributeNodesCommand(['s1', 's2', 's3'], 'horizontal')
    );
    const nodesDist = dist.document.pages[0].layers[0].nodes as ShapeNode[];
    const gap1 = nodesDist[1].x - (nodesDist[0].x + nodesDist[0].w);
    const gap2 = nodesDist[2].x - (nodesDist[1].x + nodesDist[1].w);
    expect(gap1).toBeCloseTo(gap2, 3);

    // Align left
    const aligned = assertReversible(
      dist.document,
      dist.history,
      createAlignNodesCommand(['s1', 's2', 's3'], 'left')
    );
    const nodesAligned = aligned.document.pages[0].layers[0].nodes as ShapeNode[];
    expect(nodesAligned[0].x).toBe(0);
    expect(nodesAligned[1].x).toBe(0);
    expect(nodesAligned[2].x).toBe(0);

    // Same size based on first selected ('s1': 80x40)
    const sized = assertReversible(
      aligned.document,
      aligned.history,
      createSameSizeNodesCommand(['s1', 's2', 's3'], 'both')
    );
    const nodesSized = sized.document.pages[0].layers[0].nodes as ShapeNode[];
    expect(nodesSized.every((n) => n.w === 80 && n.h === 40)).toBe(true);
  });

  it('arranges z-order (front, back, forward, backward) reversibly', () => {
    const base = createBlankDocument('ZOrder');
    const seeded = executeCommand(
      base,
      { past: [], future: [], maxSteps: 200 },
      createAddNodesCommand([
        makeShape('a', 0, 0),
        makeShape('b', 10, 10),
        makeShape('c', 20, 20),
      ]),
      1000
    );

    const front = assertReversible(
      seeded.document,
      seeded.history,
      createArrangeNodesCommand(['a'], 'front')
    );
    expect(front.document.pages[0].layers[0].nodes.map((n) => n.id)).toEqual([
      'b',
      'c',
      'a',
    ]);

    const back = assertReversible(
      front.document,
      front.history,
      createArrangeNodesCommand(['a'], 'back')
    );
    expect(back.document.pages[0].layers[0].nodes.map((n) => n.id)).toEqual([
      'a',
      'b',
      'c',
    ]);

    const fwd = assertReversible(
      back.document,
      back.history,
      createArrangeNodesCommand(['a'], 'forward')
    );
    expect(fwd.document.pages[0].layers[0].nodes.map((n) => n.id)).toEqual([
      'b',
      'a',
      'c',
    ]);

    const bwd = assertReversible(
      fwd.document,
      fwd.history,
      createArrangeNodesCommand(['a'], 'backward')
    );
    expect(bwd.document.pages[0].layers[0].nodes.map((n) => n.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('handles group/ungroup, lock/hide, geometry transforms, paste style, and delete reversibly', () => {
    const base = createBlankDocument('Ops');
    const seeded = executeCommand(
      base,
      { past: [], future: [], maxSteps: 200 },
      createAddNodesCommand([makeShape('s1', 0, 0), makeShape('s2', 150, 0)]),
      1000
    );

    const grouped = assertReversible(
      seeded.document,
      seeded.history,
      createGroupNodesCommand(['s1', 's2'], 'grp-1')
    );
    expect(expandSelectionWithGroups(grouped.document, ['s1'])).toEqual(
      expect.arrayContaining(['s1', 's2'])
    );

    const ungrouped = assertReversible(
      grouped.document,
      grouped.history,
      createUngroupNodesCommand(['s1'])
    );
    expect(
      ungrouped.document.pages[0].layers[0].nodes.some((n) => n.kind === 'group')
    ).toBe(false);

    // Lock s1 and verify move skips locked shape
    const locked = assertReversible(
      ungrouped.document,
      ungrouped.history,
      createSetNodesLockedCommand(['s1'], true)
    );
    const movedLocked = executeCommand(
      locked.document,
      locked.history,
      createMoveNodesCommand(['s1', 's2'], 30, 40),
      3000
    );
    const s1After = movedLocked.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's1'
    ) as ShapeNode;
    const s2After = movedLocked.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's2'
    ) as ShapeNode;
    expect(s1After.x).toBe(0);
    expect(s2After.x).toBe(180);

    // Hide, geometry transform, paste style, clone, and delete
    const hidden = assertReversible(
      movedLocked.document,
      movedLocked.history,
      createSetNodesHiddenCommand(['s2'], true)
    );
    const geom = assertReversible(
      hidden.document,
      hidden.history,
      createUpdateShapeGeometryCommand('s2', {
        w: 200,
        h: 80,
        rotation: 45,
        cornerRadius: 12,
      })
    );
    const styled = assertReversible(
      geom.document,
      geom.history,
      createPasteStyleCommand(['s2'], { fill: '#DCFCE7', stroke: '#10B981' })
    );
    const s2Styled = styled.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's2'
    ) as ShapeNode;
    expect(s2Styled.style.fill).toBe('#DCFCE7');

    const { cloned } = cloneNodesWithNewIds([s2Styled], 20, 20, (old) => `${old}-copy`);
    expect(cloned[0].id).toBe('s2-copy');
    expect((cloned[0] as ShapeNode).x).toBe(s2Styled.x + 20);

    assertReversible(styled.document, styled.history, createDeleteNodesCommand(['s2']));
  });
});
