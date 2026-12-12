import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import {
  createBlankDocument,
  type ContainerNode,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import {
  createAddContainerCommand,
  createMoveContainerWithChildrenCommand,
  createReparentNodesCommand,
  createUpdateContainerCommand,
} from '@/core/commands/domainCommands';
import { createDeleteNodesCommand } from '@/core/commands/nodeCommands';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import {
  CONTAINER_DEFINITIONS,
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
} from '@/engine/shapes/shapeRegistry';
import {
  buildFlattenedScene,
  findEnclosingContainer,
} from '@/core/model/sceneHelpers';

describe('Phase 3 Gate — Basic Container Engine & Reparenting', () => {
  it('reparents shapes, moves container with nested descendants in 1 undo step, and cleans up orphaned parentId on delete', () => {
    let doc = createBlankDocument('Container Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const subnet = createContainerNodeFromDefinition('network-subnet', 'c-subnet', 300, 220);
    const innerPkg = createContainerNodeFromDefinition('uml-package', 'c-inner', 300, 220);
    innerPkg.w = 180;
    innerPkg.h = 120;
    const router = createShapeNodeFromDefinition('router', 's-router', 300, 220);

    let res = executeCommand(doc, history, createAddContainerCommand(subnet), 1000);
    res = executeCommand(res.document, res.history, createAddContainerCommand(innerPkg), 2000);
    res = executeCommand(res.document, res.history, createAddNodesCommand([router]), 3000);

    // Reparent inner container into outer subnet, and router into inner container
    res = executeCommand(
      res.document,
      res.history,
      createReparentNodesCommand(['c-inner'], 'c-subnet'),
      4000
    );
    res = executeCommand(
      res.document,
      res.history,
      createReparentNodesCommand(['s-router'], 'c-inner'),
      5000
    );

    // Cycle protection: cannot parent outer subnet into its own descendant c-inner
    const cycleAttempt = executeCommand(
      res.document,
      res.history,
      createReparentNodesCommand(['c-subnet'], 'c-inner'),
      5500
    );
    const outerAfterCycle = cycleAttempt.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 'c-subnet'
    ) as ContainerNode;
    expect(outerAfterCycle.parentId).toBeNull();

    // Move outer container by (+50, +30) -> moves subnet, innerPkg, AND router in 1 step
    const beforeMove = structuredClone(res.document);
    const origRouter = beforeMove.pages[0].layers[0].nodes.find(
      (n) => n.id === 's-router'
    ) as ShapeNode;

    const moved = executeCommand(
      res.document,
      res.history,
      createMoveContainerWithChildrenCommand('c-subnet', 50, 30),
      6000
    );
    const movedRouter = moved.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's-router'
    ) as ShapeNode;
    expect(movedRouter.x).toBe(origRouter.x + 50);
    expect(movedRouter.y).toBe(origRouter.y + 30);

    // 1-step Undo restores container AND all descendants
    const undone = undoHistory(moved.document, moved.history);
    const revertedRouter = undone.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's-router'
    ) as ShapeNode;
    expect(revertedRouter.x).toBe(origRouter.x);
    expect(revertedRouter.y).toBe(origRouter.y);

    // Redo + delete inner container -> router's parentId must be cleared (zero orphan)
    const redone = redoHistory(undone.document, undone.history);
    const deleted = executeCommand(
      redone.document,
      redone.history,
      createDeleteNodesCommand(['c-inner']),
      7000
    );
    const routerAfterDelete = deleted.document.pages[0].layers[0].nodes.find(
      (n) => n.id === 's-router'
    ) as ShapeNode;
    expect(routerAfterDelete.parentId).toBeNull();

    // findEnclosingContainer resolves innermost container
    const scene = buildFlattenedScene(redone.document);
    const hit = findEnclosingContainer(scene.containers, {
      x: movedRouter.x + movedRouter.w / 2,
      y: movedRouter.y + movedRouter.h / 2,
    });
    expect(hit?.id).toBe('c-inner');
  });

  it('validates all 5 container types + fragment data against .ffd v1 JSON Schema', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);

    let doc = createBlankDocument('All Containers');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };
    expect(CONTAINER_DEFINITIONS.length).toBeGreaterThanOrEqual(5);

    CONTAINER_DEFINITIONS.forEach((def, idx) => {
      const c = createContainerNodeFromDefinition(
        def.containerType,
        `c-${idx}`,
        200 + idx * 50,
        200
      );
      const res = executeCommand(doc, history, createAddContainerCommand(c), 1000 + idx);
      doc = res.document;
      history = res.history;
    });

    const updated = executeCommand(
      doc,
      history,
      createUpdateContainerCommand('c-2', {
        title: 'loop',
        data: { operator: 'loop', guard: '[i < 10]' },
      }),
      5000
    );
    const valid = validate(updated.document);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });
});
