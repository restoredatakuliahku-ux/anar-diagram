import { describe, expect, it } from 'vitest';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createMoveNodesCommand } from '@/core/commands/nodeCommands';
import type { ShapeNode } from '@/core/model/types';

describe('Phase 1 Gate — 2,000 Shape Stress Benchmark & 200-Step Undo Stability', () => {
  it('builds SpatialIndex and queries viewport on 2,000 shapes + 3,000 connectors within budget', () => {
    const doc = createStressBenchmarkDocument(2000, 3000);

    const tBuild0 = performance.now();
    const scene = buildFlattenedScene(doc);
    const buildMs = performance.now() - tBuild0;

    expect(scene.shapes).toHaveLength(2000);
    expect(scene.connectors).toHaveLength(3000);
    expect(buildMs).toBeLessThan(250);

    const tQuery0 = performance.now();
    let totalVisible = 0;
    for (let i = 0; i < 60; i++) {
      const hits = scene.spatialIndex.queryRect({
        x: i * 40,
        y: i * 25,
        w: 1280,
        h: 800,
      });
      totalVisible += hits.length;
    }
    const avgQueryMs = (performance.now() - tQuery0) / 60;

    expect(totalVisible).toBeGreaterThan(0);
    expect(avgQueryMs).toBeLessThan(2);
  });

  it('handles 200 consecutive batch-move (50 shapes) undo/redo cycles deterministically', () => {
    const initialDoc = createStressBenchmarkDocument(2000, 3000);
    const selected50 = Array.from({ length: 50 }, (_, i) => `s-${i}`);

    let doc = initialDoc;
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const t0 = performance.now();
    for (let step = 0; step < 200; step++) {
      const res = executeCommand(
        doc,
        history,
        createMoveNodesCommand(selected50, 2, 1),
        1000 + step * 1000
      );
      doc = res.document;
      history = res.history;
    }
    const batchMoveAvgMs = (performance.now() - t0) / 200;

    expect(history.past).toHaveLength(200);
    expect(batchMoveAvgMs).toBeLessThan(25);

    const movedFirst = doc.pages[0].layers[0].nodes[0] as ShapeNode;
    const origFirst = initialDoc.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(movedFirst.x).toBe(origFirst.x + 400);
    expect(movedFirst.y).toBe(origFirst.y + 200);

    // Undo all 200 steps and verify exact restoration
    for (let step = 0; step < 200; step++) {
      const res = undoHistory(doc, history);
      doc = res.document;
      history = res.history;
    }
    expect(history.past).toHaveLength(0);
    expect(history.future).toHaveLength(200);
    expect((doc.pages[0].layers[0].nodes[0] as ShapeNode).x).toBe(origFirst.x);
    expect((doc.pages[0].layers[0].nodes[0] as ShapeNode).y).toBe(origFirst.y);

    // Redo all 200 steps
    for (let step = 0; step < 200; step++) {
      const res = redoHistory(doc, history);
      doc = res.document;
      history = res.history;
    }
    expect(history.past).toHaveLength(200);
    expect(history.future).toHaveLength(0);
    expect((doc.pages[0].layers[0].nodes[0] as ShapeNode).x).toBe(origFirst.x + 400);
  });
});
