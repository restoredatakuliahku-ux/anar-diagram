import { describe, expect, it, vi } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import {
  bytesToDataUrl,
  clearAssetCache,
  collectDocumentAssetBlobs,
  computeFittedImageSize,
  computeImageDrawRect,
  dataUrlToBytes,
  getCachedAsset,
  hydrateDocumentAssets,
  isImageShape,
  registerAssetBytes,
  resolveShapeImageDataUrl,
} from '@/engine/io/assetCache';
import { computeContentHash, parseCustomSvgShape } from '@/engine/io/importSanitizer';
import { packFfdArchive, unpackFfdArchive } from '@/engine/io/ffdCodec';
import { exportPageToSvg } from '@/engine/export/svgExporter';
import { renderContentLayer } from '@/engine/renderer/multiLayerRenderer';
import { buildFlattenedScene } from '@/core/model/sceneHelpers';
import {
  createBlankDocument,
  type AssetEntry,
  type ShapeNode,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createAddNodesWithAssetsCommand } from '@/core/store/useDocumentStore';
import { createUpdateShapeImageCommand } from '@/core/commands/pageLayerCommands';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';

// Minimal valid 1x1 PNG binary payload
const SAMPLE_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
  156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

describe('Phase 9 Gate — Full Photo / Image & Sanitized SVG Preview Engine', () => {
  it('round-trips binary <-> dataUrl and computes accurate aspect-ratio sizing & fit modes', () => {
    const dataUrl = bytesToDataUrl(SAMPLE_PNG_BYTES, 'image/png');
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    const decoded = dataUrlToBytes(dataUrl);
    expect(decoded).not.toBeNull();
    expect(decoded!.mimeType).toBe('image/png');
    expect(Array.from(decoded!.bytes)).toEqual(Array.from(SAMPLE_PNG_BYTES));

    // Proportional sizing capped at 320px
    expect(computeFittedImageSize(1600, 800, 320)).toEqual({ w: 320, h: 160 });
    expect(computeFittedImageSize(400, 800, 320)).toEqual({ w: 160, h: 320 });

    // Contain vs Cover vs Stretch destination rects
    const contain = computeImageDrawRect(200, 200, 400, 200, 'contain');
    expect(contain).toEqual({ x: -100, y: -50, w: 200, h: 100 });

    const cover = computeImageDrawRect(200, 200, 400, 200, 'cover');
    expect(cover).toEqual({ x: -200, y: -100, w: 400, h: 200 });

    const stretch = computeImageDrawRect(200, 120, 400, 200, 'stretch');
    expect(stretch).toEqual({ x: -100, y: -60, w: 200, h: 120 });
  });

  it('embeds image assets into .ffd archives, validates v1.0.0 schema, and rehydrates previews after cache clear', () => {
    clearAssetCache();
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);

    const hash = computeContentHash(SAMPLE_PNG_BYTES);
    const cached = registerAssetBytes(hash, SAMPLE_PNG_BYTES, 'image/png', 640, 480);

    const node = createShapeNodeFromDefinition('rect', 'img-1', 260, 200);
    node.w = 320;
    node.h = 240;
    node.aspectLocked = true;
    node.style = { ...node.style, fill: 'transparent', fillType: 'image', cornerRadius: 8 };
    node.text = { ...node.text, content: '' };
    node.data = {
      domain: 'image',
      imageAssetHash: hash,
      mimeType: 'image/png',
      naturalWidth: 640,
      naturalHeight: 480,
      imageFit: 'cover',
      fileName: 'architecture.png',
      showCaption: true,
    };

    const assetEntry: AssetEntry = {
      hash,
      mimeType: 'image/png',
      path: `assets/${hash}.png`,
      byteSize: SAMPLE_PNG_BYTES.byteLength,
      width: 640,
      height: 480,
    };

    let doc = createBlankDocument('Image Archive Test');
    let history: HistoryState = { past: [], future: [], maxSteps: 200 };

    const added = executeCommand(
      doc,
      history,
      createAddNodesWithAssetsCommand([node], [assetEntry], 'Import photo'),
      1000
    );
    doc = added.document;
    history = added.history;

    expect(doc.assets[hash]).toEqual(assetEntry);
    expect(validate(doc)).toBe(true);
    expect(validate.errors).toBeNull();

    // Update image fit & shape frame with 1-step Undo/Redo reversibility
    const updated = executeCommand(
      doc,
      history,
      createUpdateShapeImageCommand('img-1', {
        shapeType: 'ellipse',
        dataPatch: { imageFit: 'contain', caption: 'Server Rack' },
      }),
      2000
    );
    const updatedShape = updated.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(updatedShape.shapeType).toBe('ellipse');
    expect(updatedShape.data?.caption).toBe('Server Rack');

    const undone = undoHistory(updated.document, updated.history);
    const undoneShape = undone.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(undoneShape.shapeType).toBe('rect');

    const redone = redoHistory(undone.document, undone.history);

    // Pack into .ffd archive with binary blobs
    const blobs = collectDocumentAssetBlobs(redone.document);
    expect(Object.keys(blobs)).toContain(`assets/${hash}.png`);
    const archiveBytes = packFfdArchive(redone.document, blobs);

    // Simulate fresh app restart: clear runtime cache completely, unpack .ffd, hydrate!
    clearAssetCache();
    expect(getCachedAsset(hash)).toBeUndefined();

    const unpacked = unpackFfdArchive(archiveBytes);
    hydrateDocumentAssets(unpacked.document, unpacked.assetBlobs);

    const restoredShape = unpacked.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(isImageShape(restoredShape)).toBe(true);
    expect(resolveShapeImageDataUrl(restoredShape)).toBe(cached.dataUrl);

    // SVG export includes <clipPath>, <image href="data:image/png;base64,..."/> and caption
    const svg = exportPageToSvg(unpacked.document, unpacked.document.pages[0]);
    expect(svg).toContain('<clipPath id="clip-img-1">');
    expect(svg).toContain('href="data:image/png;base64,');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toContain('Server Rack');
  });

  it('sanitizes imported SVG markup and draws cached image via ctx.clip + ctx.drawImage on Canvas 2D', () => {
    clearAssetCache();
    const rawSvg =
      '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="50" cy="50" r="40" fill="#4F46E5" onclick="evil()"/></svg>';
    const parsed = parseCustomSvgShape(rawSvg);
    expect(parsed.sanitizedSvg).not.toContain('<script');
    expect(parsed.sanitizedSvg).not.toContain('onclick');

    const svgBytes = new TextEncoder().encode(parsed.sanitizedSvg);
    const hash = computeContentHash(svgBytes);
    const cached = registerAssetBytes(hash, svgBytes, 'image/svg+xml', 100, 100);

    // Simulate decoded image in JSDOM cache
    const fakeImg = { complete: true, naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement;
    cached.image = fakeImg;
    cached.loaded = true;

    const doc = createBlankDocument('SVG Render Test');
    const shape = createShapeNodeFromDefinition('rounded', 'svg-1', 200, 200);
    shape.style = { ...shape.style, fill: 'transparent', fillType: 'image' };
    shape.data = {
      domain: 'image',
      imageAssetHash: hash,
      importedSvgHash: hash,
      imageDataUrl: cached.dataUrl,
      mimeType: 'image/svg+xml',
      imageFit: 'contain',
    };
    doc.pages[0].layers[0].nodes.push(shape);

    const prevPath2D = (globalThis as unknown as { Path2D?: unknown }).Path2D;
    (globalThis as unknown as { Path2D: unknown }).Path2D = class {
      constructor(public d = '') {}
    };
    try {
      const clipSpy = vi.fn();
      const drawImageSpy = vi.fn();
      const mockCtx = {
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        rotate: vi.fn(),
        clip: clipSpy,
        drawImage: drawImageSpy,
        fill: vi.fn(),
        stroke: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        setLineDash: vi.fn(),
        measureText: () => ({ width: 40 }),
        fillText: vi.fn(),
      } as unknown as CanvasRenderingContext2D;

      renderContentLayer(
        mockCtx,
        800,
        600,
        1,
        buildFlattenedScene(doc),
        { offsetX: 0, offsetY: 0, zoom: 1 }
      );

      expect(clipSpy).toHaveBeenCalledTimes(1);
      expect(drawImageSpy).toHaveBeenCalledTimes(1);
      expect(drawImageSpy.mock.calls[0][0]).toBe(fakeImg);
    } finally {
      (globalThis as unknown as { Path2D?: unknown }).Path2D = prevPath2D;
    }
  });
});
