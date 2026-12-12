import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  isSafeArchivePath,
  migrateDocumentSchema,
  packFfdArchive,
  unpackFfdArchive,
} from '@/engine/io/ffdCodec';
import {
  computeContentHash,
  parseCustomSvgShape,
  sanitizeSvgMarkup,
} from '@/engine/io/importSanitizer';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';

describe('Phase 5 Gate — .ffd Round-Trip, 1 MB Open Speed & Security Audit', () => {
  it('round-trips a complex multi-page .ffd archive with binary assets losslessly', () => {
    const umlDoc = STARTER_TEMPLATES.find((t) => t.id === 'uml-class-starter')!.build();
    const erdDoc = STARTER_TEMPLATES.find((t) => t.id === 'erd-ecommerce')!.build();
    umlDoc.pages.push({ ...erdDoc.pages[0], id: 'page-2', name: 'ERD Page' });
    umlDoc.altText = 'Arsitektur Domain & Database';

    const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const hash = computeContentHash(fakePng);
    const assetPath = `assets/${hash}.png`;
    umlDoc.assets[hash] = {
      hash,
      mimeType: 'image/png',
      path: assetPath,
      byteSize: fakePng.byteLength,
    };

    const packed = packFfdArchive(umlDoc, { [assetPath]: fakePng });
    expect(packed.byteLength).toBeGreaterThan(100);

    const unpacked = unpackFfdArchive(packed);
    expect(unpacked.document).toEqual(umlDoc);
    expect(Array.from(unpacked.assetBlobs[assetPath])).toEqual(Array.from(fakePng));
  });

  it('opens a >1 MB diagram archive in under 1,000 ms (PRD Section 8 NFR)', () => {
    const bigDoc = createStressBenchmarkDocument(2000, 3000);
    const jsonSize = JSON.stringify(bigDoc).length;
    expect(jsonSize).toBeGreaterThan(1_000_000);

    const packed = packFfdArchive(bigDoc);
    const t0 = performance.now();
    const unpacked = unpackFfdArchive(packed);
    const openMs = performance.now() - t0;

    expect(unpacked.document.pages[0].layers[0].nodes).toHaveLength(5000);
    expect(openMs).toBeLessThan(1000);
  });

  it('migrates legacy v0.9 payloads safely and rejects unsupported future major versions', () => {
    const legacy = migrateDocumentSchema({
      schemaVersion: '0.9.0',
      id: 'old-1',
      title: 'Legacy',
      pages: [],
    });
    expect(legacy.schemaVersion).toBe('1.0.0');
    expect(legacy.pages.length).toBeGreaterThanOrEqual(1);

    expect(() =>
      migrateDocumentSchema({ schemaVersion: '3.0.0', id: 'future', title: 'X' })
    ).toThrow(/Unsupported/);
  });

  it('blocks zip-slip path traversal attacks inside malicious .ffd archives', () => {
    expect(isSafeArchivePath('document.json')).toBe(true);
    expect(isSafeArchivePath('assets/abc123.svg')).toBe(true);
    expect(isSafeArchivePath('../evil.txt')).toBe(false);
    expect(isSafeArchivePath('assets/../../etc/passwd')).toBe(false);
    expect(isSafeArchivePath('/etc/passwd')).toBe(false);
    expect(isSafeArchivePath('assets\\evil.png')).toBe(false);

    const evilZip = zipSync({
      'document.json': strToU8(JSON.stringify({ schemaVersion: '1.0.0', id: 'x', title: 'x' })),
      '../../etc/passwd': strToU8('root:x:0:0'),
    });
    expect(() => unpackFfdArchive(evilZip)).toThrow(/zip-slip/i);
  });

  it('sanitizes untrusted SVG imports against XSS payloads and extracts custom paths', () => {
    const evilSvg = `<svg viewBox="0 0 100 80" onload="alert(1)">
      <script>fetch("https://evil.test")</script>
      <foreignObject><body>bad</body></foreignObject>
      <a href="javascript:alert(2)"><path d="M 0 0 H 100 V 80 H 0 Z" onclick="steal()"/></a>
    </svg>`;

    const clean = sanitizeSvgMarkup(evilSvg);
    expect(clean.toLowerCase()).not.toContain('<script');
    expect(clean.toLowerCase()).not.toContain('<foreignobject');
    expect(clean.toLowerCase()).not.toContain('onload=');
    expect(clean.toLowerCase()).not.toContain('onclick=');
    expect(clean.toLowerCase()).not.toContain('javascript:');

    const imported = parseCustomSvgShape(evilSvg);
    expect(imported.pathStrings).toEqual(['M 0 0 H 100 V 80 H 0 Z']);
    expect(imported.width).toBe(100);
    expect(imported.height).toBe(80);
  });
});
