import { describe, expect, it } from 'vitest';
import {
  createAddPageCommand,
  createReplaceAllTextCommand,
  searchTextAcrossDocument,
} from '@/core/commands/pageLayerCommands';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createAddConnectorCommand } from '@/core/commands/connectorCommands';
import {
  executeCommand,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createBlankDocument, type ShapeNode } from '@/core/model/types';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';
import {
  filterPaletteItems,
  type PaletteItem,
} from '@/components/CommandPalette';

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const rgb = [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ].map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function wcagContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexToRelativeLuminance(fgHex);
  const l2 = hexToRelativeLuminance(bgHex);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

describe('Phase 4 Gate — Find & Replace, Command Palette & WCAG 2.1 AA Contrast', () => {
  it('finds and replaces text across multiple pages (shapes, UML, connectors) in 1 reversible undo step', () => {
    const base = createBlankDocument('Search');
    const hist: HistoryState = { past: [], future: [], maxSteps: 200 };

    const s1 = createShapeNodeFromDefinition('uml-class', 'u1', 100, 100);
    s1.text = { ...s1.text, content: 'UserService' };
    if (s1.data) s1.data.className = 'UserService';

    let res = executeCommand(base, hist, createAddNodesCommand([s1]), 1000);
    res = executeCommand(
      res.document,
      res.history,
      createAddConnectorCommand({
        id: 'c1',
        kind: 'connector',
        from: { kind: 'port', shapeId: 'u1', portId: 'e' },
        to: { kind: 'free', point: { x: 400, y: 100 } },
        routing: 'straight',
        waypoints: [],
        style: { stroke: '#64748B', strokeWidth: 1.5 },
        arrowStart: 'none',
        arrowEnd: 'arrow',
        labels: [{ id: 'l1', text: 'calls UserService', t: 0.5, background: true }],
      }),
      2000
    );

    // Page 2 with another matching shape
    res = executeCommand(
      res.document,
      res.history,
      createAddPageCommand('page-2', 'Detail'),
      3000
    );
    const s2 = createShapeNodeFromDefinition('process', 'p2-s1', 200, 200);
    s2.text = { ...s2.text, content: 'UserService Cache' };
    res = executeCommand(res.document, res.history, createAddNodesCommand([s2]), 4000);

    const matches = searchTextAcrossDocument(res.document, 'UserService', false);
    expect(matches).toHaveLength(3);

    const replaced = executeCommand(
      res.document,
      res.history,
      createReplaceAllTextCommand('UserService', 'AccountService', false),
      5000
    );
    expect(searchTextAcrossDocument(replaced.document, 'UserService')).toHaveLength(0);
    expect(searchTextAcrossDocument(replaced.document, 'AccountService')).toHaveLength(3);

    const u1After = replaced.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(u1After.data?.className).toBe('AccountService');

    // Single undo restores all 3 occurrences across both pages
    const undone = undoHistory(replaced.document, replaced.history);
    expect(searchTextAcrossDocument(undone.document, 'UserService')).toHaveLength(3);
  });

  it('filters Command Palette items across actions, shapes, and pages', () => {
    const noop = () => {};
    const items: PaletteItem[] = [
      { id: '1', group: 'action', label: 'Fit to Page', onSelect: noop },
      { id: '2', group: 'shape', label: 'Insert UML Class', keywords: 'uml class', onSelect: noop },
      { id: '3', group: 'page', label: 'Page: Arsitektur', keywords: 'Arsitektur', onSelect: noop },
    ];
    expect(filterPaletteItems(items, 'uml').map((i) => i.id)).toEqual(['2']);
    expect(filterPaletteItems(items, 'arsitektur').map((i) => i.id)).toEqual(['3']);
    expect(filterPaletteItems(items, 'fit').map((i) => i.id)).toEqual(['1']);
  });

  it('meets WCAG 2.1 AA (>= 4.5:1) contrast ratio for Light and Dark UI design tokens', () => {
    // Light theme tokens from PRD 6.1 & src/styles/tokens.css
    expect(wcagContrastRatio('#1B1F27', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio('#1B1F27', '#F7F8FA')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio('#6B7280', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio('#FFFFFF', '#4F46E5')).toBeGreaterThanOrEqual(4.5);

    // Dark theme tokens from PRD 6.1 & src/styles/tokens.css
    expect(wcagContrastRatio('#E8EAEE', '#1C1F24')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio('#E8EAEE', '#14161A')).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrastRatio('#9AA1AE', '#1C1F24')).toBeGreaterThanOrEqual(4.5);
  });
});
