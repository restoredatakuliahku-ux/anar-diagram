import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAddNodesCommand,
  useDocumentStore,
} from '@/core/store/useDocumentStore';
import {
  createBlankDocument,
  type ConnectorNode,
  type ShapeNode,
} from '@/core/model/types';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';
import {
  createScaleNodesCommand,
  type GroupConnectorSnapshot,
  type GroupShapeSnapshot,
} from '@/core/commands/nodeCommands';
import { createAddPageCommand } from '@/core/commands/pageLayerCommands';
import { MIN_SHAPE_SIZE } from '@/engine/geometry/geometry';
import {
  clearActiveFileBinding,
  deriveProjectTitleFromFilename,
  saveProjectBytes,
  shouldSyncTitleOnSave,
  type FileSystemFileHandleLike,
} from '@/engine/io/fileSessionService';
import { packFfdArchive, unpackFfdArchive } from '@/engine/io/ffdCodec';
import {
  buildPrintPagesPayload,
  cleanupPrintPortal,
  mountPrintPortal,
  PRINT_ROOT_ID,
  PRINT_STYLE_ID,
} from '@/engine/export/printEngine';

describe('Phase 13–16 Gate — Title Sync, Group Resize & Dedicated Vector Print Engine', () => {
  beforeEach(() => {
    clearActiveFileBinding();
    cleanupPrintPortal();
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
    clearActiveFileBinding();
    cleanupPrintPortal();
    vi.restoreAllMocks();
  });

  it('Phase 13: derives clean project title from saved filename and embeds synced title inside .ffd', async () => {
    expect(deriveProjectTitleFromFilename('Arsitektur Sistem v2.ffd')).toBe(
      'Arsitektur Sistem v2'
    );
    expect(deriveProjectTitleFromFilename('/home/user/alur-order.ffd')).toBe('alur-order');
    expect(shouldSyncTitleOnSave('Untitled Diagram', false)).toBe(true);
    expect(shouldSyncTitleOnSave('My Custom Title', false)).toBe(false);
    expect(shouldSyncTitleOnSave('My Custom Title', true)).toBe(true);

    const store = useDocumentStore.getState();
    store.replaceDocument(createBlankDocument('Untitled Diagram'));

    let writtenBlob: Blob | null = null;
    let packedBytes: Uint8Array | null = null;
    const handle: FileSystemFileHandleLike = {
      name: 'Proses Order.ffd',
      getFile: vi.fn(),
      createWritable: vi.fn().mockResolvedValue({
        write: vi.fn(async (data: Blob) => {
          writtenBlob = data;
        }),
        close: vi.fn().mockResolvedValue(undefined),
      }),
    };
    (window as unknown as Record<string, unknown>).showSaveFilePicker = vi
      .fn()
      .mockResolvedValue(handle);

    const doc = useDocumentStore.getState().document;
    let savedTitle = doc.title;
    const res = await saveProjectBytes(
      (chosenName) => {
        savedTitle = shouldSyncTitleOnSave(doc.title, false)
          ? deriveProjectTitleFromFilename(chosenName)
          : doc.title;
        packedBytes = packFfdArchive({ ...doc, title: savedTitle });
        return packedBytes;
      },
      doc.title,
      false
    );

    expect(res.status).toBe('saved');
    expect(savedTitle).toBe('Proses Order');
    store.setDocumentTitleSilent(savedTitle);
    store.markClean();
    expect(useDocumentStore.getState().document.title).toBe('Proses Order');
    expect(useDocumentStore.getState().dirty).toBe(false);

    // Confirm saved .ffd bytes themselves carry the updated title!
    expect(writtenBlob).not.toBeNull();
    expect(packedBytes).not.toBeNull();
    expect(writtenBlob!.size).toBe(packedBytes!.byteLength);
    const unpacked = unpackFfdArchive(packedBytes!);
    expect(unpacked.document.title).toBe('Proses Order');
  });

  it('Phase 14: scales grouped shapes & internal connector waypoints proportionally with MIN_SHAPE_SIZE guard and 1-step Undo', () => {
    const store = useDocumentStore.getState();
    store.replaceDocument(createBlankDocument('Group Resize Test'));

    const s1: ShapeNode = {
      ...createShapeNodeFromDefinition('process', 'rs-1', 100, 100),
      x: 100,
      y: 100,
      w: 100,
      h: 60,
    };
    const s2: ShapeNode = {
      ...createShapeNodeFromDefinition('process', 'rs-2', 300, 100),
      x: 260,
      y: 100,
      w: 100,
      h: 60,
    };
    const conn: ConnectorNode = {
      id: 'rc-1',
      kind: 'connector',
      from: { kind: 'port', shapeId: 'rs-1', portId: 'e' },
      to: { kind: 'port', shapeId: 'rs-2', portId: 'w' },
      routing: 'orthogonal',
      waypoints: [{ x: 230, y: 130 }],
      jumpStyle: 'none',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [],
    };
    store.dispatch(createAddNodesCommand([s1, s2, conn], 'Add group items'));

    const initialBounds = { x: 100, y: 100, w: 260, h: 60 };
    const shapeSnaps: GroupShapeSnapshot[] = [
      { id: 'rs-1', x: 100, y: 100, w: 100, h: 60 },
      { id: 'rs-2', x: 260, y: 100, w: 100, h: 60 },
    ];
    const connSnaps: GroupConnectorSnapshot[] = [
      { id: 'rc-1', waypoints: [{ x: 230, y: 130 }] },
    ];

    // Scale 2x horizontally and 2x vertically
    store.dispatch(
      createScaleNodesCommand(
        shapeSnaps,
        connSnaps,
        initialBounds,
        { x: 100, y: 100, w: 520, h: 120 },
        'scale-key'
      )
    );

    const scaledScene = buildFlattenedScene(useDocumentStore.getState().document);
    const rs1 = scaledScene.shapeMap.get('rs-1')!;
    const rs2 = scaledScene.shapeMap.get('rs-2')!;
    const rc1 = scaledScene.connectors[0];

    expect(rs1).toMatchObject({ x: 100, y: 100, w: 200, h: 120 });
    expect(rs2).toMatchObject({ x: 420, y: 100, w: 200, h: 120 });
    expect(rc1.waypoints).toEqual([{ x: 360, y: 160 }]);

    // Extreme shrink must clamp safely above MIN_SHAPE_SIZE without NaN
    store.dispatch(
      createScaleNodesCommand(
        shapeSnaps,
        connSnaps,
        initialBounds,
        { x: 100, y: 100, w: 10, h: 10 },
        'scale-tiny'
      )
    );
    const tinyScene = buildFlattenedScene(useDocumentStore.getState().document);
    expect(tinyScene.shapeMap.get('rs-1')!.w).toBeGreaterThanOrEqual(MIN_SHAPE_SIZE);
    expect(tinyScene.shapeMap.get('rs-1')!.h).toBeGreaterThanOrEqual(MIN_SHAPE_SIZE);

    // Undo twice -> returns to exact original coordinates and waypoint
    store.undo();
    store.undo();
    const reverted = buildFlattenedScene(useDocumentStore.getState().document);
    expect(reverted.shapeMap.get('rs-1')).toMatchObject({ x: 100, y: 100, w: 100, h: 60 });
    expect(reverted.shapeMap.get('rs-2')).toMatchObject({ x: 260, y: 100, w: 100, h: 60 });
    expect(reverted.connectors[0].waypoints).toEqual([{ x: 230, y: 130 }]);
  });

  it('Phase 16: mounts clean Vector SVG Print Portal for active page, selection, and multi-page with proper @page orientation & DOM cleanup', () => {
    const store = useDocumentStore.getState();
    const doc = createBlankDocument('Diagram Cetak');
    doc.pages[0].size = {
      preset: 'A4',
      width: 794,
      height: 1123,
      orientation: 'portrait',
      showBounds: true,
    };
    store.replaceDocument(doc);
    const s1 = createShapeNodeFromDefinition('process', 'p-s1', 200, 200);
    s1.text = { ...s1.text, content: 'Proses Utama' };
    store.dispatch(createAddNodesCommand([s1], 'Add print shape'));
    store.dispatch(createAddPageCommand('page-2', 'Halaman 2'));

    const latestDoc = useDocumentStore.getState().document;

    // 1. Single portrait page
    const single = buildPrintPagesPayload(latestDoc, {
      area: 'page',
      activePage: latestDoc.pages[0],
    });
    expect(single.pages).toHaveLength(1);
    expect(single.orientation).toBe('portrait');
    expect(single.pageRuleCss).toContain('size: portrait');
    expect(single.pages[0].svg).toContain('Proses Utama');

    // 2. All pages -> mounts 2 vector sheets & cleans up cleanly
    const { payload, cleanup } = mountPrintPortal(latestDoc, { area: 'all' });
    expect(payload.pages).toHaveLength(2);
    const root = document.getElementById(PRINT_ROOT_ID);
    const style = document.getElementById(PRINT_STYLE_ID);
    expect(root).not.toBeNull();
    expect(style?.textContent).toContain('@page');
    expect(root?.querySelectorAll('section.nodo-print-page')).toHaveLength(2);
    expect(root?.querySelectorAll('svg.nodo-print-svg')).toHaveLength(2);

    cleanup();
    expect(document.getElementById(PRINT_ROOT_ID)).toBeNull();
    expect(document.getElementById(PRINT_STYLE_ID)).toBeNull();
  });
});
