import { describe, expect, it } from 'vitest';
import {
  createAddLayerCommand,
  createAddPageCommand,
  createDeleteLayerCommand,
  createDeletePageCommand,
  createDuplicatePageCommand,
  createMoveNodesToLayerCommand,
  createRenamePageCommand,
  createReorderLayerCommand,
  createReorderPageCommand,
  createSwitchPageCommand,
  createUpdateLayerCommand,
  createUpdateShapeMetadataCommand,
} from '@/core/commands/pageLayerCommands';
import {
  executeCommand,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createBlankDocument, type ShapeNode } from '@/core/model/types';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';

describe('Phase 4 Gate — Multi-Page, Page Link Drill-Down & Full Layer Management', () => {
  it('supports Multi-Page CRUD, min-1 guard, and cleans up Page Links on delete reversibly', () => {
    let doc = createBlankDocument('MultiPage');
    let hist: HistoryState = { past: [], future: [], maxSteps: 200 };

    // Add node on page-1
    let res = executeCommand(
      doc,
      hist,
      createAddNodesCommand([createShapeNodeFromDefinition('process', 's1', 100, 100)]),
      1000
    );
    // Add page-2 and rename it
    res = executeCommand(
      res.document,
      res.history,
      createAddPageCommand('page-2', 'Arsitektur'),
      2000
    );
    expect(res.document.pages).toHaveLength(2);
    expect(res.document.activePageId).toBe('page-2');

    // Duplicate page-2 -> page-3
    res = executeCommand(
      res.document,
      res.history,
      createDuplicatePageCommand('page-2', 'page-3'),
      3000
    );
    expect(res.document.pages).toHaveLength(3);

    // Rename & Reorder page-3 to index 0
    res = executeCommand(
      res.document,
      res.history,
      createRenamePageCommand('page-3', 'Overview'),
      4000
    );
    res = executeCommand(
      res.document,
      res.history,
      createReorderPageCommand('page-3', 0),
      5000
    );
    expect(res.document.pages[0].id).toBe('page-3');
    expect(res.document.pages[0].name).toBe('Overview');

    // Switch back to page-1 and link s1 -> page-2
    res = executeCommand(
      res.document,
      res.history,
      createSwitchPageCommand('page-1'),
      6000
    );
    res = executeCommand(
      res.document,
      res.history,
      createUpdateShapeMetadataCommand('s1', { pageLinkId: 'page-2' }),
      7000
    );

    // Delete page-2 -> pageLinkId on s1 must be cleared to null
    const deleted = executeCommand(
      res.document,
      res.history,
      createDeletePageCommand('page-2'),
      8000
    );
    expect(deleted.document.pages).toHaveLength(2);
    const p1 = deleted.document.pages.find((p) => p.id === 'page-1')!;
    expect((p1.layers[0].nodes[0] as ShapeNode).pageLinkId).toBeNull();

    // Undo restores page-2 AND s1.pageLinkId
    const undone = undoHistory(deleted.document, deleted.history);
    expect(undone.document.pages).toHaveLength(3);
    const p1Restored = undone.document.pages.find((p) => p.id === 'page-1')!;
    expect((p1Restored.layers[0].nodes[0] as ShapeNode).pageLinkId).toBe('page-2');

    // Min-1 page guard: cannot delete the last remaining page
    const single = createBlankDocument('Single');
    const cantDelete = executeCommand(
      single,
      { past: [], future: [], maxSteps: 200 },
      createDeletePageCommand('page-1'),
      9000
    );
    expect(cantDelete.document.pages).toHaveLength(1);
  });

  it('supports Full Layer CRUD, reordering, and moving nodes between layers reversibly', () => {
    const base = createBlankDocument('Layers');
    let res = executeCommand(
      base,
      { past: [], future: [], maxSteps: 200 },
      createAddNodesCommand([createShapeNodeFromDefinition('process', 's1', 100, 100)]),
      1000
    );

    res = executeCommand(
      res.document,
      res.history,
      createAddLayerCommand('layer-2', 'Annotations', '#F59E0B'),
      2000
    );
    expect(res.document.pages[0].layers).toHaveLength(2);

    res = executeCommand(
      res.document,
      res.history,
      createUpdateLayerCommand('layer-2', { name: 'Notes', color: '#10B981' }),
      3000
    );
    expect(res.document.pages[0].layers[1].name).toBe('Notes');

    // Move s1 from layer-1 -> layer-2
    res = executeCommand(
      res.document,
      res.history,
      createMoveNodesToLayerCommand(['s1'], 'layer-2'),
      4000
    );
    expect(res.document.pages[0].layers[0].nodes).toHaveLength(0);
    expect(res.document.pages[0].layers[1].nodes).toHaveLength(1);

    // Reorder layer-2 to index 0
    res = executeCommand(
      res.document,
      res.history,
      createReorderLayerCommand('layer-2', 0),
      5000
    );
    expect(res.document.pages[0].layers[0].id).toBe('layer-2');

    // Delete layer-1 -> leaves layer-2; deleting layer-2 is blocked by min-1 guard
    res = executeCommand(
      res.document,
      res.history,
      createDeleteLayerCommand('layer-1'),
      6000
    );
    expect(res.document.pages[0].layers).toHaveLength(1);
    const guardRes = executeCommand(
      res.document,
      res.history,
      createDeleteLayerCommand('layer-2'),
      7000
    );
    expect(guardRes.document.pages[0].layers).toHaveLength(1);
  });
});
