import { beforeEach, describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import {
  buildCustomShapeOutline,
  buildSvgPathFromVertices,
  createDefaultCustomPorts,
  createDeleteProjectCustomShapeCommand,
  createUpsertProjectCustomShapeCommand,
  deleteGlobalCustomShape,
  flipVertices,
  GLOBAL_CUSTOM_SHAPES_STORAGE_KEY,
  inferPortDirection,
  loadGlobalCustomShapes,
  normalizeVerticesToBounds,
  scaleCenteredSvgPath,
  simplifyFreehandPoints,
  upsertGlobalCustomShape,
  VERTEX_STARTER_PRESETS,
} from '@/engine/shapes/customShapeStore';
import {
  buildShapePathIR,
  createShapeNodeFromDefinition,
  getCustomShapeDefinitions,
  searchShapes,
  syncCustomShapesToRegistry,
  unregisterCustomShape,
} from '@/engine/shapes/shapeRegistry';
import {
  createBlankDocument,
  type CustomShapeRecord,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { packFfdArchive, unpackFfdArchive } from '@/engine/io/ffdCodec';

describe('Phase 10 Gate — Custom Shape Studio v2, Dual Storage (Project/App) & Safe Delete', () => {
  beforeEach(() => {
    window.localStorage.removeItem(GLOBAL_CUSTOM_SHAPES_STORAGE_KEY);
    syncCustomShapesToRegistry([], []);
  });

  it('builds responsive sharp & smooth curved SVG paths, simplifies freehand strokes, flips & normalizes vertices', () => {
    const tri = VERTEX_STARTER_PRESETS.find((p) => p.id === 'triangle')!.vertices;
    const p100 = buildSvgPathFromVertices(tri, 100, 100, true);
    const p200 = buildSvgPathFromVertices(tri, 200, 100, true);
    expect(p100).toContain('M 0.00 -44.00');
    expect(p200).toContain('L 90.00 40.00');
    expect(p100.endsWith('Z')).toBe(true);

    // Smooth curve vertices produce quadratic Q segments
    const blob = VERTEX_STARTER_PRESETS.find((p) => p.id === 'cloud-blob')!.vertices;
    const smoothPath = buildSvgPathFromVertices(blob, 140, 100, true);
    expect(smoothPath).toContain('Q ');
    expect(smoothPath).not.toContain('NaN');

    // Freehand stroke simplification reduces dense raw mouse points into clean smooth vertices
    const rawCircle = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return { x: Math.cos(a) * 0.4, y: Math.sin(a) * 0.35 };
    });
    const simplified = simplifyFreehandPoints(rawCircle, 0.03);
    expect(simplified.length).toBeGreaterThanOrEqual(4);
    expect(simplified.length).toBeLessThan(rawCircle.length);
    expect(simplified.every((v) => v.smooth)).toBe(true);

    // Flip & normalize
    const flipped = flipVertices([{ x: 0.25, y: -0.2 }], 'x');
    expect(flipped[0]).toEqual({ x: -0.25, y: -0.2 });

    const normalized = normalizeVerticesToBounds([
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.3 },
    ]);
    expect(Math.max(...normalized.map((v) => Math.abs(v.x)))).toBeCloseTo(0.44, 2);

    // Arbitrary centered SVG path scaler
    const scaled = scaleCenteredSvgPath('M -50 -40 H 50 V 40 Z', 2, 1.5);
    expect(scaled).toBe('M -100 -60 H 100 V 60 Z');

    // Port direction inference
    expect(inferPortDirection(0.5, 0.02)).toBe('N');
    expect(inferPortDirection(0.98, 0.5)).toBe('E');
    expect(inferPortDirection(0.5, 0.98)).toBe('S');
    expect(inferPortDirection(0.02, 0.5)).toBe('W');
    expect(inferPortDirection(0.5, 0.5)).toBe('any');
  });

  it('persists Project-scoped custom shapes inside .ffd (v1.0.0 schema valid + 1-step Undo/Redo) and Global App shapes in localStorage', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);

    const starVerts = VERTEX_STARTER_PRESETS.find((p) => p.id === 'star')!.vertices;
    const projectRecord: CustomShapeRecord = {
      id: 'custom-star-badge',
      name: 'Star Badge',
      scope: 'project',
      defaultW: 130,
      defaultH: 130,
      fill: '#FEF3C7',
      stroke: '#F59E0B',
      strokeWidth: 1.5,
      vertices: starVerts,
      closed: true,
      pathD: buildSvgPathFromVertices(starVerts, 120, 100, true),
      pathBoxW: 120,
      pathBoxH: 100,
      ports: createDefaultCustomPorts(),
      updatedAt: new Date().toISOString(),
    };

    const appRecord: CustomShapeRecord = {
      ...structuredClone(projectRecord),
      id: 'custom-global-shield',
      name: 'Global Shield',
      scope: 'app',
      vertices: VERTEX_STARTER_PRESETS.find((p) => p.id === 'shield')!.vertices,
    };

    // 1. Project-scoped upsert + Undo/Redo + .ffd roundtrip
    let doc = createBlankDocument('Custom Shapes Doc');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const added = executeCommand(
      doc,
      history,
      createUpsertProjectCustomShapeCommand(projectRecord),
      1000
    );
    expect(added.document.customShapes).toHaveLength(1);
    expect(validate(added.document)).toBe(true);
    expect(validate.errors).toBeNull();

    // Roundtrip .ffd archive preserves doc.customShapes
    const bytes = packFfdArchive(added.document);
    const { document: unpacked } = unpackFfdArchive(bytes);
    expect(unpacked.customShapes).toHaveLength(1);
    expect(unpacked.customShapes![0].id).toBe('custom-star-badge');
    expect(unpacked.customShapes![0].vertices).toHaveLength(10);

    // Delete project shape is 1-step Undoable
    const deleted = executeCommand(
      added.document,
      added.history,
      createDeleteProjectCustomShapeCommand('custom-star-badge'),
      2000
    );
    expect(deleted.document.customShapes).toHaveLength(0);

    const undoneDelete = undoHistory(deleted.document, deleted.history);
    expect(undoneDelete.document.customShapes).toHaveLength(1);

    const redoneDelete = redoHistory(undoneDelete.document, undoneDelete.history);
    expect(redoneDelete.document.customShapes).toHaveLength(0);

    // 2. Global App-scoped storage persists & deletes cleanly
    upsertGlobalCustomShape(appRecord);
    expect(loadGlobalCustomShapes().map((r) => r.id)).toEqual(['custom-global-shield']);

    deleteGlobalCustomShape('custom-global-shield');
    expect(loadGlobalCustomShapes()).toHaveLength(0);
  });

  it('supports unregister/delete from Library while safely rendering existing canvas instances via customShapeFallback', () => {
    const arrowVerts = VERTEX_STARTER_PRESETS.find((p) => p.id === 'arrow-right')!.vertices;
    const rec: CustomShapeRecord = {
      id: 'custom-promo-arrow',
      name: 'Promo Arrow',
      scope: 'project',
      defaultW: 150,
      defaultH: 90,
      fill: '#DCFCE7',
      stroke: '#10B981',
      vertices: arrowVerts,
      closed: true,
      pathD: buildSvgPathFromVertices(arrowVerts, 120, 100, true),
      pathBoxW: 120,
      pathBoxH: 100,
      ports: createDefaultCustomPorts(),
      updatedAt: new Date().toISOString(),
    };

    const beforeSearch = searchShapes('', 'id');
    syncCustomShapesToRegistry([rec], []);
    const afterSearch = searchShapes('', 'id');
    expect(afterSearch).not.toBe(beforeSearch);
    expect(afterSearch.filter((d) => d.isCustom).map((d) => d.type)).toContain('custom-promo-arrow');
    expect(getCustomShapeDefinitions().map((d) => d.type)).toContain('custom-promo-arrow');

    // Create a node on canvas, resize it to 240x120
    const canvasNode = createShapeNodeFromDefinition('custom-promo-arrow', 'n-custom-1', 200, 200);
    canvasNode.w = 240;
    canvasNode.h = 120;
    const expectedBeforeDelete = buildShapePathIR(canvasNode).outline;
    expect(expectedBeforeDelete).toBe(buildCustomShapeOutline(rec, 240, 120));

    // Deleting a built-in shape must ALWAYS be rejected
    expect(unregisterCustomShape('process')).toBe(false);

    // Deleting the custom shape removes it from Library...
    expect(unregisterCustomShape('custom-promo-arrow')).toBe(true);
    expect(getCustomShapeDefinitions().map((d) => d.type)).not.toContain('custom-promo-arrow');

    // ...yet the existing node on canvas STILL renders its exact custom arrow geometry via fallback!
    const outlineAfterDelete = buildShapePathIR(canvasNode).outline;
    expect(outlineAfterDelete).toBe(expectedBeforeDelete);
  });
});
