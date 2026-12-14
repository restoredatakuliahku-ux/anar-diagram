import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { createBlankDocument, type CustomShapeRecord } from '@/core/model/types';
import { executeCommand, type HistoryState } from '@/core/commands/command';

const createHistoryState = (): HistoryState => ({ past: [], future: [], maxSteps: 200 });
import {
  createUpdateDiagramThemeCommand,
  createUpdateNodesStyleCommand,
} from '@/core/commands/pageLayerCommands';
import {
  createRotateNodesCommand,
  createUpdateGridCommand,
} from '@/core/commands/nodeCommands';
import { hitTestOuterCornerRotateZone } from '@/engine/geometry/geometry';
import { createUpdateErdEntityCommand } from '@/core/commands/domainCommands';
import { useEditorStore } from '@/core/store/useEditorStore';
import {
  createStandaloneLineNode,
  isConnectorDangling,
  snapLineEndPoint,
} from '@/engine/connectors/connectorGeometry';
import { reorderItems } from '@/components/DomainInspector';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';
import { exportPageToSvg } from '@/engine/export/svgExporter';
import { exportDocumentToVectorPdf } from '@/engine/export/rasterPdfExporter';
import {
  createElementFromDragBounds,
  createElementFromPreset,
  createDefaultCustomPorts,
  createUniqueCustomShapeId,
  flipCustomElements,
  normalizeCustomElementsToBounds,
} from '@/engine/shapes/customShapeStore';
import {
  buildShapePathIR,
  createShapeNodeFromDefinition,
  syncCustomShapesToRegistry,
} from '@/engine/shapes/shapeRegistry';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const schemaJson = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'docs/schemas/ffd-document-v1.schema.json'), 'utf8')
);
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validateFfd = ajv.compile(schemaJson);

describe('Phase 17–20 Gate — Canvas Interactions, Styling, ERD Parity & Multi-Element Custom Shapes', () => {
  it('Phase 17: disables Tauri WebView2 native OLE drag-drop hijack & supports standalone lines + pointer DnD state', () => {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')
    );
    expect(tauriConf.app?.windows?.[0]?.dragDropEnabled).toBe(false);

    const solidLine = createStandaloneLineNode('line-1', { x: 100, y: 100 }, { x: 260, y: 100 }, 'solid');
    const arrowLine = createStandaloneLineNode('line-2', { x: 100, y: 140 }, { x: 260, y: 140 }, 'arrow');
    const dashedLine = createStandaloneLineNode('line-3', { x: 100, y: 180 }, { x: 260, y: 180 }, 'dashed');

    expect(isConnectorDangling(solidLine, new Map())).toBe(false);
    expect(arrowLine.arrowEnd).toBe('arrow');
    expect(dashedLine.style.strokeDash).toBe('dashed');

    const snappedH = snapLineEndPoint({ x: 0, y: 0 }, { x: 100, y: 5 }, 15);
    expect(snappedH.y).toBe(0);
    expect(snappedH.x).toBeGreaterThan(95);

    useEditorStore.getState().startPlacingLine('arrow');
    expect(useEditorStore.getState().activeTool).toBe('place');
    expect(useEditorStore.getState().placingLinePreset).toBe('arrow');

    useEditorStore.getState().setLibraryDrag({
      kind: 'shape',
      itemType: 'rect',
      label: 'Persegi',
      clientX: 250,
      clientY: 180,
    });
    expect(useEditorStore.getState().libraryDrag?.itemType).toBe('rect');
    useEditorStore.getState().setLibraryDrag(null);
    useEditorStore.getState().setActiveTool('select');
  });

  it('Phase 18: updates canvas surround color, page background, grid color, and None fill/border cleanly within .ffd schema', () => {
    let doc = createBlankDocument();
    let history = createHistoryState();
    const shape = createShapeNodeFromDefinition('rect', 's-style', 200, 200);
    doc.pages[0].layers[0].nodes.push(shape);

    ({ document: doc, history } = executeCommand(
      doc,
      history,
      createUpdateDiagramThemeCommand(
        { ...doc.theme, pageBackground: '#FFFDF5', canvasSurroundColor: '#1E293B' },
        false
      )
    ));
    ({ document: doc, history } = executeCommand(
      doc,
      history,
      createUpdateGridCommand({ type: 'line', size: 25, color: '#94A3B8' })
    ));
    ({ document: doc, history } = executeCommand(
      doc,
      history,
      createUpdateNodesStyleCommand(['s-style'], {
        fillType: 'none',
        fill: 'transparent',
        strokeWidth: 0,
        stroke: 'transparent',
      })
    ));

    expect(doc.theme.pageBackground).toBe('#FFFDF5');
    expect(doc.theme.canvasSurroundColor).toBe('#1E293B');
    expect(doc.pages[0].grid.color).toBe('#94A3B8');
    expect(doc.pages[0].grid.type).toBe('line');
    expect(doc.pages[0].grid.size).toBe(25);

    const updatedShape = doc.pages[0].layers[0].nodes[0];
    expect(updatedShape.kind === 'shape' && updatedShape.style.fillType).toBe('none');
    expect(updatedShape.kind === 'shape' && updatedShape.style.strokeWidth).toBe(0);

    const valid = validateFfd(doc);
    expect(valid, JSON.stringify(validateFfd.errors)).toBe(true);
  });

  it('Phase 19: reorders ERD columns cleanly and achieves Canvas/SVG/PDF ERD export parity', async () => {
    const cols = ['id', 'email', 'name', 'created_at'];
    expect(reorderItems(cols, 3, 1)).toEqual(['id', 'created_at', 'email', 'name']);
    expect(reorderItems(cols, 0, 2)).toEqual(['email', 'name', 'id', 'created_at']);

    let erdDoc = STARTER_TEMPLATES.find((t) => t.id === 'erd-ecommerce')!.build();
    const usersShape = erdDoc.pages[0].layers[0].nodes.find((n) => n.id === 'e-users');
    expect(usersShape?.kind).toBe('shape');
    if (usersShape?.kind === 'shape') {
      const origCols = (usersShape.data as { columns: Array<{ id: string; name: string; dataType: string; isPk?: boolean; isFk?: boolean }> }).columns;
      const reordered = reorderItems(origCols, origCols.length - 1, 1);
      erdDoc = executeCommand(
        erdDoc,
        createHistoryState(),
        createUpdateErdEntityCommand('e-users', {
          domain: 'erd-entity',
          tableName: 'users',
          columns: reordered,
        })
      ).document;
      const updated = erdDoc.pages[0].layers[0].nodes.find((n) => n.id === 'e-users');
      expect(
        updated?.kind === 'shape' &&
          (updated.data as { columns: Array<{ name: string }> }).columns[1].name
      ).toBe(origCols[origCols.length - 1].name);
    }

    // SVG export matches Canvas 2D ERD badges (#FEF3C7 PK, #E0F2FE FK) & clipPath
    const svg = exportPageToSvg(erdDoc, erdDoc.pages[0]);
    expect(svg).toContain('clip-erd-e-users');
    expect(svg).toContain('fill="#FEF3C7"');
    expect(svg).toContain('fill="#B45309">PK</text>');
    expect(svg).toContain('fill="#E0F2FE"');
    expect(svg).toContain('fill="#0369A1">FK</text>');

    // Vector PDF export succeeds with ERD tables & Crow's Foot markers
    const pdfBytes = await exportDocumentToVectorPdf(erdDoc, { scope: 'active' });
    expect(pdfBytes.byteLength).toBeGreaterThan(1500);
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-');
  });

  it('Phase 20: composes multi-element custom shapes (polygon + ellipse + dashed line), validates .ffd schema, and exports sub-layers', () => {
    const rectEl = createElementFromPreset('rect', 'el-1', 0.9, 0, 0);
    const circleEl = createElementFromDragBounds(
      'ellipse',
      { x: -0.2, y: -0.35 },
      { x: 0.2, y: -0.05 },
      'el-2',
      true
    );
    expect(circleEl.kind).toBe('ellipse');
    expect(circleEl.rx).toBeGreaterThan(0.1);
    expect(circleEl.ry).toBeGreaterThan(0.1);
    circleEl.fill = '#FEF3C7';
    const lineEl = createElementFromDragBounds(
      'line',
      { x: -0.4, y: 0.22 },
      { x: 0.4, y: 0.24 },
      'el-3',
      true
    );
    expect(lineEl.kind).toBe('line');
    expect(lineEl.vertices?.[0].y).toBe(lineEl.vertices?.[1].y);
    lineEl.strokeDash = 'dashed';

    const combined = normalizeCustomElementsToBounds([rectEl, circleEl, lineEl]);
    const flipped = flipCustomElements(combined, 'x');
    expect(flipped).toHaveLength(3);

    const record: CustomShapeRecord = {
      id: 'custom-multi-card',
      name: 'Kartu Multi-Elemen',
      scope: 'project',
      defaultW: 140,
      defaultH: 110,
      fill: '#EEF0FF',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      elements: combined,
      pathD: 'M -60 -50 H 60 V 50 H -60 Z',
      pathBoxW: 120,
      pathBoxH: 100,
      ports: createDefaultCustomPorts(),
      updatedAt: new Date().toISOString(),
    };

    const doc = createBlankDocument();
    doc.customShapes = [record];
    syncCustomShapesToRegistry(doc.customShapes, []);

    const node = createShapeNodeFromDefinition(record.id, 's-custom-multi', 300, 260);
    doc.pages[0].layers[0].nodes.push(node);

    const ir = buildShapePathIR(node);
    expect(ir.subLayers?.length).toBe(3);
    expect(ir.subLayers?.[1].fill).toBe('#FEF3C7');
    expect(ir.subLayers?.[2].strokeDash).toBe('dashed');

    const svg = exportPageToSvg(doc, doc.pages[0]);
    expect(svg).toContain('fill="#FEF3C7"');
    expect(svg).toContain('stroke-dasharray="6 4"');

    const valid = validateFfd(doc);
    expect(valid, JSON.stringify(validateFfd.errors)).toBe(true);

    // Creating another shape with the same name must produce a unique ID instead of overwriting!
    const id2 = createUniqueCustomShapeId('Kartu Multi-Elemen', [record.id]);
    expect(id2).toBe('custom-kartu-multi-elemen');
    const id3 = createUniqueCustomShapeId('Shape Baru', ['custom-shape-baru', 'custom-shape-baru-2']);
    expect(id3).toBe('custom-shape-baru-3');
  });

  it('Outer-corner rotation: detects outer corner rotate halo without stealing inner resize & rotates Groups cleanly', () => {
    const rect = { x: 100, y: 100, w: 200, h: 100 };
    // Inside rect -> never triggers outer rotate
    expect(hitTestOuterCornerRotateZone({ x: 105, y: 105 }, rect, 1, 0)).toBeNull();
    // Directly on SE corner (<= 9px) -> reserved for resize handle
    expect(hitTestOuterCornerRotateZone({ x: 302, y: 202 }, rect, 1, 0)).toBeNull();
    // Just outside SE corner (~16px away) -> triggers curved rotate cursor!
    expect(hitTestOuterCornerRotateZone({ x: 312, y: 212 }, rect, 1, 0)).toBe('se');
    expect(hitTestOuterCornerRotateZone({ x: 88, y: 88 }, rect, 1, 0)).toBe('nw');

    // Group rotation rotates multiple shapes around shared center cleanly
    let doc = createBlankDocument();
    const s1 = createShapeNodeFromDefinition('rect', 'g-s1', 150, 200);
    const s2 = createShapeNodeFromDefinition('rect', 'g-s2', 350, 200);
    doc.pages[0].layers[0].nodes.push(s1, s2);
    const rotated = executeCommand(
      doc,
      createHistoryState(),
      createRotateNodesCommand(
        [
          { id: s1.id, x: s1.x, y: s1.y, w: s1.w, h: s1.h, rotation: 0 },
          { id: s2.id, x: s2.x, y: s2.y, w: s2.w, h: s2.h, rotation: 0 },
        ],
        [],
        { x: 250, y: 200 },
        90
      )
    ).document;
    const r1 = rotated.pages[0].layers[0].nodes[0];
    const r2 = rotated.pages[0].layers[0].nodes[1];
    expect(r1.kind === 'shape' && r1.rotation).toBe(90);
    expect(r2.kind === 'shape' && r2.rotation).toBe(90);
    expect(r1.kind === 'shape' && Math.round(r1.x + r1.w / 2)).toBe(250);
    expect(r2.kind === 'shape' && Math.round(r2.x + r2.w / 2)).toBe(250);
  });
});
