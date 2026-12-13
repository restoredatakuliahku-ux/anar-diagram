import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createBlankDocument } from '@/core/model/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('Phase 6 Gate — Release Readiness v1.0.0, Security & License Compliance', () => {
  it('enforces exact semver version parity across package.json, Cargo.toml, tauri.conf.json, and document meta', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')
    );
    const cargoToml = fs.readFileSync(path.join(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
    const doc = createBlankDocument();

    expect(pkg.version).toBe('1.2.0');
    expect(tauriConf.version).toBe(pkg.version);
    expect(cargoToml).toMatch(new RegExp(`^version\\s*=\\s*"${pkg.version.replace(/\./g, '\\.')}"`, 'm'));
    expect(doc.meta.appVersion).toBe(pkg.version);
  });

  it('configures strict offline-first CSP, cross-OS installers, updater artifacts, and .ffd association', () => {
    const tauriConf = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')
    );

    const csp: string = tauriConf.app?.security?.csp ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain('https://*');
    expect(csp).not.toContain('http://*');

    const targets: string[] = tauriConf.bundle?.targets ?? [];
    expect(targets).toEqual(expect.arrayContaining(['msi', 'dmg', 'appimage', 'deb']));
    expect(tauriConf.bundle?.createUpdaterArtifacts).toBe(true);

    const assoc = tauriConf.bundle?.fileAssociations ?? [];
    expect(assoc.some((a: { ext: string[] }) => a.ext.includes('ffd'))).toBe(true);
  });

  it('audits all runtime npm dependencies for permissive licenses (zero GPL/AGPL violations)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const runtimeDeps = Object.keys(pkg.dependencies ?? {});
    expect(runtimeDeps.length).toBeGreaterThan(0);

    const allowedPattern =
      /^\(?(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause)(\s+OR\s+(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause))*\)?$/i;
    for (const dep of runtimeDeps) {
      const depPkgPath = path.join(ROOT, 'node_modules', dep, 'package.json');
      const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
      const lic = String(depPkg.license ?? '');
      expect(lic, `Unexpected license "${lic}" for ${dep}`).toMatch(allowedPattern);
    }
  });

  it('verifies release workflows, user guides (ID/EN), and beta testing protocol exist', () => {
    const requiredFiles = [
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml',
      'docs/user-guide-id.md',
      'docs/user-guide-en.md',
      'docs/beta-testing-protocol.md',
    ];
    for (const rel of requiredFiles) {
      const full = path.join(ROOT, rel);
      expect(fs.existsSync(full), `Missing ${rel}`).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(200);
    }
  });
});
