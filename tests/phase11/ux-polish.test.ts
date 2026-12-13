import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { createBlankDocument, type ConnectorNode } from '@/core/model/types';
import {
  createAddPageCommand,
  createDeletePageCommand,
  createRenameDocumentCommand,
  createRenamePageCommand,
} from '@/core/commands/pageLayerCommands';
import {
  createAddConnectorCommand,
  createSwapConnectorArrowsCommand,
} from '@/core/commands/connectorCommands';
import {
  createAddContainerCommand,
  createUpdateContainerCommand,
} from '@/core/commands/domainCommands';
import { createContainerNodeFromDefinition } from '@/engine/shapes/shapeRegistry';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(...flattenKeys(value as Record<string, unknown>, full));
    } else {
      out.push(full);
    }
  }
  return out.sort();
}

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = hexToRelativeLuminance(hexA);
  const l2 = hexToRelativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

describe('Phase 11 Gate — Minimalist UI Polish, Workflow Commands, i18n Parity & WCAG AA', () => {
  it('reverses document rename, page rename/delete, container rename, and connector arrow swap cleanly via Undo/Redo', () => {
    const store = useDocumentStore.getState();
    const blank = createBlankDocument('Arsitektur Awal');
    store.replaceDocument(blank);

    // 1. Document rename + undo/redo
    store.dispatch(createRenameDocumentCommand('Arsitektur Sistem v2'));
    expect(useDocumentStore.getState().document.title).toBe('Arsitektur Sistem v2');
    expect(useDocumentStore.getState().history.past.at(-1)?.label).toContain(
      'Arsitektur Sistem v2'
    );
    store.undo();
    expect(useDocumentStore.getState().document.title).toBe('Arsitektur Awal');
    store.redo();
    expect(useDocumentStore.getState().document.title).toBe('Arsitektur Sistem v2');

    // 2. Page add, inline rename, delete + min-1-page guard
    store.dispatch(createAddPageCommand('page-2', 'Alur Pembayaran'));
    expect(useDocumentStore.getState().document.pages).toHaveLength(2);
    store.dispatch(createRenamePageCommand('page-2', 'Alur Checkout'));
    expect(useDocumentStore.getState().document.pages[1].name).toBe('Alur Checkout');
    store.dispatch(createDeletePageCommand('page-2'));
    expect(useDocumentStore.getState().document.pages).toHaveLength(1);
    store.undo();
    expect(useDocumentStore.getState().document.pages).toHaveLength(2);

    // Deleting last remaining page must be guarded
    store.dispatch(createDeletePageCommand('page-2'));
    const onlyPageId = useDocumentStore.getState().document.pages[0].id;
    store.dispatch(createDeletePageCommand(onlyPageId));
    expect(useDocumentStore.getState().document.pages).toHaveLength(1);

    // 3. Container inline title rename + undo
    const cont = createContainerNodeFromDefinition('swimlane', 'cont-1', 200, 200);
    store.dispatch(createAddContainerCommand(cont));
    store.dispatch(createUpdateContainerCommand('cont-1', { title: 'Tim Backend' }));
    const updatedCont = useDocumentStore
      .getState()
      .document.pages[0].layers[0].nodes.find((n) => n.id === 'cont-1');
    expect(updatedCont?.kind === 'container' && updatedCont.title).toBe('Tim Backend');
    store.undo();
    const revertedCont = useDocumentStore
      .getState()
      .document.pages[0].layers[0].nodes.find((n) => n.id === 'cont-1');
    expect(revertedCont?.kind === 'container' && revertedCont.title).toBe(cont.title);

    // 4. Swap connector arrows + undo/redo
    const conn: ConnectorNode = {
      id: 'conn-swap',
      kind: 'connector',
      from: { kind: 'free', point: { x: 40, y: 40 } },
      to: { kind: 'free', point: { x: 240, y: 40 } },
      routing: 'orthogonal',
      waypoints: [],
      jumpStyle: 'arc',
      style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
      arrowStart: 'none',
      arrowEnd: 'arrow',
      labels: [],
    };
    store.dispatch(createAddConnectorCommand(conn));
    store.dispatch(createSwapConnectorArrowsCommand('conn-swap'));
    const swapped = useDocumentStore
      .getState()
      .document.pages[0].layers[0].nodes.find((n) => n.id === 'conn-swap') as ConnectorNode;
    expect(swapped.arrowStart).toBe('arrow');
    expect(swapped.arrowEnd).toBe('none');
    store.undo();
    const unswapped = useDocumentStore
      .getState()
      .document.pages[0].layers[0].nodes.find((n) => n.id === 'conn-swap') as ConnectorNode;
    expect(unswapped.arrowStart).toBe('none');
    expect(unswapped.arrowEnd).toBe('arrow');
  });

  it('maintains 100% i18n key parity between id.json and en.json with non-empty values', () => {
    const idJson = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src/i18n/locales/id.json'), 'utf8')
    ) as Record<string, unknown>;
    const enJson = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'src/i18n/locales/en.json'), 'utf8')
    ) as Record<string, unknown>;

    const idKeys = flattenKeys(idJson);
    const enKeys = flattenKeys(enJson);
    expect(idKeys).toEqual(enKeys);
    expect(idKeys.length).toBeGreaterThanOrEqual(95);

    const getVal = (obj: Record<string, unknown>, dotted: string): unknown =>
      dotted.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown>)?.[k], obj);

    for (const key of idKeys) {
      expect(String(getVal(idJson, key) ?? '').trim().length, `Empty ID value: ${key}`).toBeGreaterThan(0);
      expect(String(getVal(enJson, key) ?? '').trim().length, `Empty EN value: ${key}`).toBeGreaterThan(0);
    }
  });

  it('passes WCAG 2.1 AA contrast (>= 4.5:1) for Light and Dark mode UI tokens', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
    const extractBlock = (selector: string): Record<string, string> => {
      const idx = css.indexOf(selector);
      const start = css.indexOf('{', idx);
      const end = css.indexOf('}', start);
      const body = css.slice(start + 1, end);
      const map: Record<string, string> = {};
      for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)) {
        map[m[1]] = m[2];
      }
      return map;
    };

    const light = extractBlock(':root');
    const dark = extractBlock('.dark');

    // Light mode checks
    expect(contrastRatio(light['--text'], light['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light['--text-muted'], light['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light['--text-muted'], light['--bg-app'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light['--primary'], light['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light['--primary'], light['--primary-soft'])).toBeGreaterThanOrEqual(4.5);

    // Dark mode checks
    expect(contrastRatio(dark['--text'], dark['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark['--text-muted'], dark['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark['--primary'], dark['--bg-panel'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark['--primary'], dark['--primary-soft'])).toBeGreaterThanOrEqual(4.5);
  });
});
