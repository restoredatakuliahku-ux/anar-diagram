import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ICONS_DIR = path.join(ROOT, 'src-tauri/icons');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  expect(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
    true
  );
  // IHDR width & height at bytes 16..23 (big-endian uint32)
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

describe('Phase 12 Gate — Desktop .exe / Multi-OS Packaging Readiness', () => {
  it('verifies all required Tauri 2 native icon files exist with valid PNG/ICO/ICNS/SVG headers', () => {
    expect(readPngDimensions(path.join(ICONS_DIR, '32x32.png'))).toEqual({ width: 32, height: 32 });
    expect(readPngDimensions(path.join(ICONS_DIR, '128x128.png'))).toEqual({
      width: 128,
      height: 128,
    });
    expect(readPngDimensions(path.join(ICONS_DIR, '128x128@2x.png'))).toEqual({
      width: 256,
      height: 256,
    });
    expect(readPngDimensions(path.join(ICONS_DIR, 'icon.png'))).toEqual({
      width: 1024,
      height: 1024,
    });

    // Windows .ico header: reserved=0x0000, type=0x0001 (ICO), count >= 4
    const ico = fs.readFileSync(path.join(ICONS_DIR, 'icon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(4);

    // macOS .icns header: ASCII "icns" + matching file length
    const icns = fs.readFileSync(path.join(ICONS_DIR, 'icon.icns'));
    expect(icns.subarray(0, 4).toString('ascii')).toBe('icns');
    expect(icns.readUInt32BE(4)).toBe(icns.byteLength);

    // Vector source SVG & public web logo/favicon assets
    const svg = fs.readFileSync(path.join(ICONS_DIR, 'icon.svg'), 'utf8');
    expect(svg).toContain('<svg');
    expect(fs.existsSync(path.join(ROOT, 'public/icon.svg'))).toBe(true);
    expect(readPngDimensions(path.join(ROOT, 'public/nodo-logo.png'))).toEqual({
      width: 256,
      height: 256,
    });
    expect(readPngDimensions(path.join(ROOT, 'public/favicon.png'))).toEqual({
      width: 64,
      height: 64,
    });
  });

  it('registers all bundle icons in src-tauri/tauri.conf.json and configures NSIS/MSI/DMG/AppImage/deb targets', () => {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')
    );

    expect(tauriConf.productName).toBe('Nodo');
    expect(tauriConf.identifier).toBe('app.nodo.desktop');

    const icons: string[] = tauriConf.bundle?.icon ?? [];
    expect(icons).toEqual(
      expect.arrayContaining([
        'icons/32x32.png',
        'icons/128x128.png',
        'icons/128x128@2x.png',
        'icons/icon.icns',
        'icons/icon.ico',
      ])
    );
    for (const rel of icons) {
      expect(fs.existsSync(path.join(ROOT, 'src-tauri', rel)), `Missing ${rel}`).toBe(true);
    }

    const targets: string[] = tauriConf.bundle?.targets ?? [];
    expect(targets).toEqual(expect.arrayContaining(['msi', 'nsis', 'dmg', 'appimage', 'deb']));
  });

  it('configures unsigned-installer fallback in GitHub Actions release workflow and complete Phase 8-12 review docs', () => {
    const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
    expect(workflow).toContain('windows-latest');
    expect(workflow).toMatch(/macos-(latest|15-intel)/);
    expect(workflow).toContain('ubuntu-22.04');
    expect(workflow).toContain('createUpdaterArtifacts');
    expect(workflow).toContain('tauri.unsigned.json');

    const reviewDoc = path.join(ROOT, 'docs/reviews/phase-8-12-review.md');
    expect(fs.existsSync(reviewDoc)).toBe(true);
    expect(fs.statSync(reviewDoc).size).toBeGreaterThan(500);
  });
});
