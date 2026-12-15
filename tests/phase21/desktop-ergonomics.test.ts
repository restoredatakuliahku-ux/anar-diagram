import { describe, expect, it, beforeEach } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schemaJson from '../../docs/schemas/ffd-document-v1.schema.json';
import {
  createBlankDocument,
  type ConnectorNode,
  type GroupNode,
  type ShapeNode,
} from '@/core/model/types';
import { executeCommand, undoHistory, type HistoryState } from '@/core/commands/command';
import {
  cloneNodesWithNewIds,
  createAlignNodesCommand,
  createDistributeNodesCommand,
  createGroupNodesCommand,
} from '@/core/commands/nodeCommands';
import { createUpdateConnectorsCommand } from '@/core/commands/connectorCommands';
import { createAddPageCommand } from '@/core/commands/pageLayerCommands';
import {
  buildFlattenedScene,
  collectRelevantConnectors,
  collectSelectionSubgraph,
} from '@/core/model/sceneHelpers';
import {
  clearActiveFileBinding,
  saveProjectBytes,
  setActiveFileBinding,
} from '@/engine/io/fileSessionService';
import { useEditorStore } from '@/core/store/useEditorStore';
import {
  buildShapePathIR,
  CONTAINER_DEFINITIONS,
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
  getDiagramModeConfig,
  getShapesByCategory,
} from '@/engine/shapes/shapeRegistry';
import { getSwimlaneData } from '@/engine/domains/swimlane';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';
import { exportPageToSvg } from '@/engine/export/svgExporter';

const emptyHistory = (): HistoryState => ({
  past: [],
  future: [],
  maxSteps: 200,
});

function makeShape(id: string, x: number, y: number, w = 120, h = 60): ShapeNode {
  const s = createShapeNodeFromDefinition('process', id, x + w / 2, y + h / 2);
  s.x = x;
  s.y = y;
  s.w = w;
  s.h = h;
  return s;
}

function makeConnector(
  id: string,
  fromId: string,
  toId: string,
  waypoints: Array<{ x: number; y: number }> = []
): ConnectorNode {
  return {
    id,
    kind: 'connector',
    parentId: null,
    from: { kind: 'port', shapeId: fromId, portId: 'e' },
    to: { kind: 'port', shapeId: toId, portId: 'w' },
    routing: 'orthogonal',
    waypoints,
    jumpStyle: 'arc',
    style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid', opacity: 1 },
    arrowStart: 'none',
    arrowEnd: 'arrow',
    labels: [{ id: `lbl-${id}`, text: 'Next', t: 0.5, background: true }],
  };
}

describe('Phase 21–24: Desktop Ergonomics, Group Feel, Object Align & Activity Diagram', () => {
  beforeEach(() => {
    clearActiveFileBinding();
  });

  // ── Phase 21: Save-Session Fix (#8) & Auto-Save Preferences (#3) ──
  describe('Phase 21: Save session persistence & Auto-Save options', () => {
    it('does NOT re-open Save As dialog on Ctrl+S after virtual binding + adding a page', async () => {
      const doc = createBlankDocument('Arsitektur Sistem');
      // 1st save without native picker asks UI for Save As dialog
      const first = await saveProjectBytes(new Uint8Array([1, 2, 3]), doc.title, false);
      expect(first.status).toBe('needs-fallback-dialog');

      // User completes Save As once -> binds virtual file name
      setActiveFileBinding({ kind: 'virtual', name: 'arsitektur-sistem.ffd' });

      // User adds a new page
      const { document: docWithPage2 } = executeCommand(
        doc,
        emptyHistory(),
        createAddPageCommand('page-2', 'Halaman 2')
      );
      expect(docWithPage2.pages).toHaveLength(2);

      // Subsequent Ctrl+S (forceSaveAs = false) saves in-place without popping Save As!
      const second = await saveProjectBytes(
        () => new Uint8Array([9, 8, 7]),
        docWithPage2.title,
        false
      );
      expect(second.status).toBe('saved');
      expect(second.inPlace).toBe(true);
      expect(second.fileName).toBe('arsitektur-sistem.ffd');
      expect(second.virtualBytes).toEqual(new Uint8Array([9, 8, 7]));

      // Explicit Save As (forceSaveAs = true) still prompts dialog
      const saveAs = await saveProjectBytes(
        new Uint8Array([4, 5]),
        docWithPage2.title,
        true
      );
      expect(saveAs.status).toBe('needs-fallback-dialog');
    });

    it('updates Auto-Save toggle and interval cleanly in editor store', () => {
      const store = useEditorStore.getState();
      store.setAutoSaveEnabled(false);
      expect(useEditorStore.getState().autoSaveEnabled).toBe(false);

      store.setAutoSaveIntervalSec(60);
      expect(useEditorStore.getState().autoSaveIntervalSec).toBe(60);

      // Restore defaults
      store.setAutoSaveEnabled(true);
      store.setAutoSaveIntervalSec(30);
    });
  });

  // ── Phase 22: Copy/Duplicate with Connectors (#9) & Batch Connector Styling (#5) ──
  describe('Phase 22: Subgraph copy/duplicate & batch connector styling', () => {
    it('collects internal connectors and GroupNode on Copy/Duplicate and remaps IDs cleanly', () => {
      const doc = createBlankDocument('Copy Subgraph');
      const s1 = makeShape('s1', 100, 100);
      const s2 = makeShape('s2', 320, 100);
      const s3 = makeShape('s3', 600, 100);
      const c12 = makeConnector('c12', 's1', 's2', [{ x: 260, y: 130 }]);
      const c23 = makeConnector('c23', 's2', 's3');
      const grp: GroupNode = {
        id: 'grp-1',
        kind: 'group',
        parentId: null,
        childIds: ['s1', 's2', 'c12'],
      };
      doc.pages[0].layers[0].nodes = [s1, s2, s3, c12, c23, grp];

      const scene = buildFlattenedScene(doc);
      // User only selected shapes s1 & s2 (like marquee selection)
      const subgraph = collectSelectionSubgraph(scene, ['s1', 's2']);
      const kinds = subgraph.map((n) => n.id);
      expect(kinds).toContain('s1');
      expect(kinds).toContain('s2');
      expect(kinds).toContain('c12'); // internal connector auto-included!
      expect(kinds).toContain('grp-1'); // intact group auto-included!
      expect(kinds).not.toContain('c23'); // external connector NOT included

      // Clone for cross-page paste / duplicate
      let seq = 1;
      const { cloned, idMap } = cloneNodesWithNewIds(subgraph, 24, 24, (old) => `${old}-copy-${seq++}`);
      const clonedConn = cloned.find((n) => n.kind === 'connector') as ConnectorNode;
      const clonedGrp = cloned.find((n) => n.kind === 'group') as GroupNode;

      expect(clonedConn).toBeDefined();
      expect(clonedConn.from.kind === 'port' && clonedConn.from.shapeId).toBe(idMap.get('s1'));
      expect(clonedConn.to.kind === 'port' && clonedConn.to.shapeId).toBe(idMap.get('s2'));
      expect(clonedConn.waypoints[0]).toEqual({ x: 284, y: 154 });
      expect(clonedGrp.childIds).toEqual([
        idMap.get('s1'),
        idMap.get('s2'),
        idMap.get('c12'),
      ]);
    });

    it('batch-styles all connectors inside a selected Group in 1 single Undo step', () => {
      const doc = createBlankDocument('Group Connector Styling');
      const s1 = makeShape('s1', 80, 100);
      const s2 = makeShape('s2', 280, 100);
      const s3 = makeShape('s3', 480, 100);
      const c1 = makeConnector('c1', 's1', 's2');
      const c2 = makeConnector('c2', 's2', 's3');
      doc.pages[0].layers[0].nodes = [s1, s2, s3, c1, c2];

      const { document: groupedDoc, history: h1 } = executeCommand(
        doc,
        emptyHistory(),
        createGroupNodesCommand(['s1', 's2', 's3'], 'grp-a')
      );

      const scene = buildFlattenedScene(groupedDoc);
      const relevant = collectRelevantConnectors(scene, ['s1', 's2', 's3']);
      expect(relevant.map((c) => c.id)).toEqual(['c1', 'c2']);

      const { document: styledDoc, history: h2 } = executeCommand(
        groupedDoc,
        h1,
        createUpdateConnectorsCommand(
          relevant.map((c) => c.id),
          {
            routing: 'curved',
            arrowEnd: 'diamond-filled',
            style: { stroke: '#EF4444', strokeWidth: 3, strokeDash: 'dashed' },
          }
        )
      );

      const updatedConns = styledDoc.pages[0].layers[0].nodes.filter(
        (n): n is ConnectorNode => n.kind === 'connector'
      );
      expect(updatedConns).toHaveLength(2);
      for (const c of updatedConns) {
        expect(c.routing).toBe('curved');
        expect(c.arrowEnd).toBe('diamond-filled');
        expect(c.style.stroke).toBe('#EF4444');
        expect(c.style.strokeWidth).toBe(3);
        expect(c.style.strokeDash).toBe('dashed');
      }

      // Single Undo reverts BOTH connectors cleanly
      const undone = undoHistory(styledDoc, h2);
      const revertedConns = undone.document.pages[0].layers[0].nodes.filter(
        (n): n is ConnectorNode => n.kind === 'connector'
      );
      expect(revertedConns[0].routing).toBe('orthogonal');
      expect(revertedConns[1].style.stroke).toBe('#64748B');
    });
  });

  // ── Phase 23: Smart Object Align (1 Shape & Atomic Group) (#4 & #7) ──
  describe('Phase 23: Smart Object Align (Single Shape & Atomic Group)', () => {
    it('aligns a single shape relative to active Page bounds (left/center/right/top/middle/bottom)', () => {
      const doc = createBlankDocument('Single Shape Align');
      const pageW = doc.pages[0].size.width;
      const pageH = doc.pages[0].size.height;
      const s1 = makeShape('s1', 95, 110, 120, 60);
      doc.pages[0].layers[0].nodes = [s1];

      let res = executeCommand(doc, emptyHistory(), createAlignNodesCommand(['s1'], 'center'));
      let out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.x + out.w / 2).toBeCloseTo(pageW / 2, 4);

      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1'], 'middle'));
      out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.y + out.h / 2).toBeCloseTo(pageH / 2, 4);

      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1'], 'left'));
      out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.x).toBeCloseTo(0, 4);

      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1'], 'top'));
      out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.y).toBeCloseTo(0, 4);

      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1'], 'right'));
      out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.x + out.w).toBeCloseTo(pageW, 4);

      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1'], 'bottom'));
      out = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
      expect(out.y + out.h).toBeCloseTo(pageH, 4);
    });

    it('aligns a Group atomically as 1 card without collapsing children onto 1 point', () => {
      const doc = createBlankDocument('Atomic Group Align');
      const pageW = doc.pages[0].size.width;
      const pageH = doc.pages[0].size.height;

      const s1 = makeShape('s1', 40, 50, 100, 60);
      const s2 = makeShape('s2', 240, 150, 100, 60); // offset dx=200, dy=100 from s1
      const c12 = makeConnector('c12', 's1', 's2', [{ x: 190, y: 120 }]);
      doc.pages[0].layers[0].nodes = [s1, s2, c12];

      let res = executeCommand(
        doc,
        emptyHistory(),
        createGroupNodesCommand(['s1', 's2'], 'grp-card')
      );

      // Align Center & Middle on the Group
      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1', 's2'], 'center'));
      res = executeCommand(res.document, res.history, createAlignNodesCommand(['s1', 's2'], 'middle'));

      const ns1 = res.document.pages[0].layers[0].nodes.find((n) => n.id === 's1') as ShapeNode;
      const ns2 = res.document.pages[0].layers[0].nodes.find((n) => n.id === 's2') as ShapeNode;
      const nc12 = res.document.pages[0].layers[0].nodes.find((n) => n.id === 'c12') as ConnectorNode;

      // Relative layout inside the Group MUST stay 100% preserved!
      expect(ns2.x - ns1.x).toBeCloseTo(200, 4);
      expect(ns2.y - ns1.y).toBeCloseTo(100, 4);

      // Combined Group bounding box (300 x 160) MUST be centered & middled on the Page!
      const groupMidX = (ns1.x + (ns2.x + ns2.w)) / 2;
      const groupMidY = (ns1.y + (ns2.y + ns2.h)) / 2;
      expect(groupMidX).toBeCloseTo(pageW / 2, 4);
      expect(groupMidY).toBeCloseTo(pageH / 2, 4);

      // Internal connector waypoint translated by exact same delta
      const dx = ns1.x - 40;
      const dy = ns1.y - 50;
      expect(nc12.waypoints[0].x).toBeCloseTo(190 + dx, 4);
      expect(nc12.waypoints[0].y).toBeCloseTo(120 + dy, 4);
    });

    it('distributes 3 atomic units (including a Group) evenly without tearing the Group apart', () => {
      const doc = createBlankDocument('Distribute Units');
      const g1 = makeShape('g1', 0, 100, 60, 40);
      const g2 = makeShape('g2', 80, 100, 60, 40); // Group total width = 140 (0..140)
      const mid = makeShape('mid', 200, 100, 60, 40);
      const right = makeShape('right', 540, 100, 60, 40); // 540..600
      doc.pages[0].layers[0].nodes = [g1, g2, mid, right];

      let res = executeCommand(
        doc,
        emptyHistory(),
        createGroupNodesCommand(['g1', 'g2'], 'grp-left')
      );
      res = executeCommand(
        res.document,
        res.history,
        createDistributeNodesCommand(['g1', 'g2', 'mid', 'right'], 'horizontal')
      );

      const ng1 = res.document.pages[0].layers[0].nodes.find((n) => n.id === 'g1') as ShapeNode;
      const ng2 = res.document.pages[0].layers[0].nodes.find((n) => n.id === 'g2') as ShapeNode;
      const nMid = res.document.pages[0].layers[0].nodes.find((n) => n.id === 'mid') as ShapeNode;

      // Group spacing preserved
      expect(ng2.x - ng1.x).toBeCloseTo(80, 4);
      // Total span = 600, widths = 140 + 60 + 60 = 260, gap = 340 / 2 = 170 => mid.x = 140 + 170 = 310
      expect(nMid.x).toBeCloseTo(310, 4);
    });
  });

  // ── Phase 24: UML 2.5 Activity Diagram Library & Template (#10) ──
  describe('Phase 24: UML 2.5 Activity Diagram library & starter template', () => {
    it('registers all 11 standard UML 2.5 Activity Diagram shapes with valid Shared Path IR', () => {
      const activityShapes = getShapesByCategory('activity');
      expect(activityShapes).toHaveLength(11);

      const expectedTypes = [
        'act-initial',
        'act-action',
        'act-decision',
        'act-fork-h',
        'act-fork-v',
        'act-send-signal',
        'act-accept-event',
        'act-time-event',
        'act-flow-final',
        'act-final',
        'act-object',
      ];
      for (const t of expectedTypes) {
        const node = createShapeNodeFromDefinition(t, `test-${t}`, 200, 200);
        expect(node.shapeType).toBe(t);
        const ir = buildShapePathIR(node);
        expect(ir.outline.length).toBeGreaterThan(5);
      }

      // Bullseye Activity Final has 2 sub-layers (outer ring + inner filled dot)
      const finalNode = createShapeNodeFromDefinition('act-final', 'f1', 100, 100);
      const finalIr = buildShapePathIR(finalNode);
      expect(finalIr.subLayers).toHaveLength(2);

      // Flow Final has X cross detail paths
      const flowFinalNode = createShapeNodeFromDefinition('act-flow-final', 'ff1', 100, 100);
      const flowFinalIr = buildShapePathIR(flowFinalNode);
      expect(flowFinalIr.details).toHaveLength(2);
    });

    it('provides uml-activity diagram mode and AJV-valid Activity Diagram starter template', () => {
      const modeCfg = getDiagramModeConfig('uml-activity');
      expect(modeCfg.mode).toBe('uml-activity');
      expect(modeCfg.priorityCategories[0]).toBe('activity');

      const tpl = STARTER_TEMPLATES.find((t) => t.id === 'uml-activity-order');
      expect(tpl).toBeDefined();
      const doc = tpl!.build();
      expect(doc.diagramMode).toBe('uml-activity');

      const ajv = new Ajv2020({ allErrors: true });
      addFormats(ajv);
      const validate = ajv.compile(schemaJson);
      const ok = validate(doc);
      expect(ok, JSON.stringify(validate.errors)).toBe(true);

      // SVG export renders cleanly with template labels
      const svg = exportPageToSvg(doc, doc.pages[0]);
      expect(svg).toContain('Terima Pesanan');
      expect(svg).toContain('Proses Pembayaran');
      expect(svg).toContain('Kirim Resi');
    });

    it('provides Use Case Boundary in UML and Horizontal/Vertical Swimlanes in Activity Diagram', () => {
      const boundaryDef = CONTAINER_DEFINITIONS.find((c) => c.presetId === 'uml-boundary');
      const swimHDef = CONTAINER_DEFINITIONS.find((c) => c.presetId === 'swimlane-horizontal');
      const swimVDef = CONTAINER_DEFINITIONS.find((c) => c.presetId === 'swimlane-vertical');

      expect(boundaryDef?.labelId).toBe('Use Case Boundary');
      expect(boundaryDef?.categories).toContain('uml');
      expect(swimHDef?.categories).toContain('activity');
      expect(swimVDef?.categories).toContain('activity');

      const cBoundary = createContainerNodeFromDefinition('uml-boundary', 'ub-1', 300, 300);
      const cSwimH = createContainerNodeFromDefinition('swimlane-horizontal', 'sh-1', 400, 300);
      const cSwimV = createContainerNodeFromDefinition('swimlane-vertical', 'sv-1', 400, 300);

      expect(cBoundary.containerType).toBe('uml-boundary');
      expect(cSwimH.containerType).toBe('swimlane');
      expect(cSwimV.containerType).toBe('swimlane');
      expect(getSwimlaneData(cSwimH)?.orientation).toBe('horizontal');
      expect(getSwimlaneData(cSwimV)?.orientation).toBe('vertical');

      // Ensure all three validate against .ffd v1 JSON Schema
      const doc = createBlankDocument('Activity & Use Case Containers');
      doc.pages[0].layers[0].nodes = [cBoundary, cSwimH, cSwimV];
      const ajv = new Ajv2020({ allErrors: true });
      addFormats(ajv);
      const validate = ajv.compile(schemaJson);
      expect(validate(doc), JSON.stringify(validate.errors)).toBe(true);
    });
  });
});
