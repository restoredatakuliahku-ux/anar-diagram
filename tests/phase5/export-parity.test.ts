import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { PDFDocument } from 'pdf-lib';
import schema from '../../docs/schemas/ffd-document-v1.schema.json';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';
import { exportPageToSvg } from '@/engine/export/svgExporter';
import {
  computePrintTiles,
  exportDocumentToVectorPdf,
} from '@/engine/export/rasterPdfExporter';

describe('Phase 5 Gate — 10 Starter Templates, SVG Shared-IR Export, Vector PDF & Print Tiling', () => {
  it('validates all starter templates against .ffd v1 JSON Schema', () => {
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(11);
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(schema);

    for (const tpl of STARTER_TEMPLATES) {
      const doc = tpl.build();
      const ok = validate(doc);
      expect(validate.errors).toBeNull();
      expect(ok).toBe(true);
      expect(doc.pages[0].layers[0].nodes.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('exports SVG with Shared IR paths, WCAG title/desc, UML compartments, ERD PK/FK, and selection crop', () => {
    const umlDoc = STARTER_TEMPLATES.find((t) => t.id === 'uml-class-starter')!.build();
    umlDoc.altText = 'Diagram kelas domain inti';
    const umlSvg = exportPageToSvg(umlDoc, umlDoc.pages[0]);

    expect(umlSvg).toContain('<svg ');
    expect(umlSvg).toContain('<title>');
    expect(umlSvg).toContain('<desc>Diagram kelas domain inti</desc>');
    expect(umlSvg).toContain('«interface»');
    expect(umlSvg).toContain('Repository');

    const erdDoc = STARTER_TEMPLATES.find((t) => t.id === 'erd-ecommerce')!.build();
    const erdSvg = exportPageToSvg(erdDoc, erdDoc.pages[0]);
    expect(erdSvg).toContain('#FEF3C7');
    expect(erdSvg).toContain('>PK</text>');
    expect(erdSvg).toContain('>id</text>');
    expect(erdSvg).toContain('orders');

    const seqDoc = STARTER_TEMPLATES.find((t) => t.id === 'uml-sequence-auth')!.build();
    const seqSvg = exportPageToSvg(seqDoc, seqDoc.pages[0]);
    expect(seqSvg).toContain('POST /login');
    expect(seqSvg).toContain('[token valid]');

    // Selection crop exports smaller viewBox than full page
    const selSvg = exportPageToSvg(erdDoc, erdDoc.pages[0], {
      area: 'selection',
      selectedIds: ['e-users'],
      transparentBg: true,
    });
    expect(selSvg).toContain('users');
    expect(selSvg).not.toContain('order_items');
  });

  it('generates valid single-page and multi-page Vector PDFs via pdf-lib', async () => {
    const doc = STARTER_TEMPLATES.find((t) => t.id === 'flowchart-basic')!.build();
    const erd = STARTER_TEMPLATES.find((t) => t.id === 'erd-ecommerce')!.build();
    doc.pages.push({ ...erd.pages[0], id: 'page-2', name: 'Database' });

    const singleBytes = await exportDocumentToVectorPdf(doc, { scope: 'active' });
    const header = new TextDecoder().decode(singleBytes.slice(0, 5));
    expect(header).toBe('%PDF-');
    const singleLoaded = await PDFDocument.load(singleBytes);
    expect(singleLoaded.getPageCount()).toBe(1);

    const allBytes = await exportDocumentToVectorPdf(doc, { scope: 'all' });
    const allLoaded = await PDFDocument.load(allBytes);
    expect(allLoaded.getPageCount()).toBe(2);
  });

  it('computes multi-page print tiling grid accurately', () => {
    const tiled = computePrintTiles(
      { x: 0, y: 0, w: 2000, h: 1400 },
      1000,
      700,
      1
    );
    expect(tiled.cols).toBe(2);
    expect(tiled.rows).toBe(2);
    expect(tiled.tiles).toHaveLength(4);
    expect(tiled.tiles[3].viewportRect).toEqual({
      x: 1000,
      y: 700,
      w: 1000,
      h: 700,
    });
  });
});
