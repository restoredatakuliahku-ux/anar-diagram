import { describe, expect, it } from 'vitest';
import {
  computeAutoFitShapeHeight,
  estimateTextWidth,
  layoutWrappedText,
} from '@/engine/text/textLayout';
import {
  BUILTIN_DIAGRAM_THEMES,
  BUILTIN_STYLE_PRESETS,
  deriveGradientEndColor,
} from '@/engine/styling/stylePresets';
import {
  createApplyStylePresetToPageCommand,
  createUpdateDiagramThemeCommand,
  createUpdateNodesStyleCommand,
  createUpdateShapeMetadataCommand,
  createUpdateShapeTextCommand,
} from '@/core/commands/pageLayerCommands';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '@/core/commands/command';
import { createBlankDocument, type ShapeNode } from '@/core/model/types';
import { createAddNodesCommand } from '@/core/store/useDocumentStore';
import { createShapeNodeFromDefinition } from '@/engine/shapes/shapeRegistry';

describe('Phase 4 Gate — Text Layout IR, Styling Presets & Independent Diagram Themes', () => {
  it('wraps multi-line paragraphs and bullet lists deterministically and computes auto-fit height', () => {
    const raw = 'Ringkasan proses bisnis utama\n- Validasi data masuk\n- Simpan ke database';
    const layout = layoutWrappedText(raw, 110, { fontSize: 13 }, (s) =>
      estimateTextWidth(s, 13, false)
    );
    expect(layout.lines.length).toBeGreaterThanOrEqual(4);
    expect(layout.lines.some((l) => l.isBullet && l.text.startsWith('• '))).toBe(true);

    const fittedH = computeAutoFitShapeHeight(raw, 120, { fontSize: 13 });
    expect(fittedH).toBeGreaterThan(60);
  });

  it('applies rich text, gradients, presets, metadata, and independent diagram themes reversibly', () => {
    expect(BUILTIN_STYLE_PRESETS).toHaveLength(5);
    expect(BUILTIN_DIAGRAM_THEMES).toHaveLength(5);
    expect(deriveGradientEndColor('#4F46E5')).toMatch(/^#[0-9a-f]{6}$/i);

    let doc = createBlankDocument('Styling Test');
    let hist: HistoryState = { past: [], future: [], maxSteps: 200 };
    const s1 = createShapeNodeFromDefinition('process', 's1', 200, 150);
    let res = executeCommand(doc, hist, createAddNodesCommand([s1]), 1000);

    // Rich text edit + auto-resize
    res = executeCommand(
      res.document,
      res.history,
      createUpdateShapeTextCommand(
        's1',
        {
          content: 'Line 1\n- Item A\n- Item B\n- Item C',
          fontWeight: 'bold',
          fontStyle: 'italic',
          textDecoration: 'underline',
          alignH: 'left',
          rotateWithShape: false,
        },
        true
      ),
      2000
    );
    const sAfterText = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(sAfterText.text?.fontWeight).toBe('bold');
    expect(sAfterText.text?.rotateWithShape).toBe(false);
    expect(sAfterText.h).toBeGreaterThan(60);

    // Gradient fill + shadow + opacity
    res = executeCommand(
      res.document,
      res.history,
      createUpdateNodesStyleCommand(['s1'], {
        fillType: 'linear-gradient',
        fill: '#4F46E5',
        shadow: true,
        opacity: 0.85,
      }),
      3000
    );
    const sAfterStyle = res.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(sAfterStyle.style.fillType).toBe('linear-gradient');
    expect(sAfterStyle.style.shadow).toBe(true);
    expect(sAfterStyle.style.opacity).toBe(0.85);

    // Independent Diagram Theme (Blueprint) + Sketch preset
    const blueprint = BUILTIN_DIAGRAM_THEMES.find((t) => t.id === 'blueprint')!;
    res = executeCommand(
      res.document,
      res.history,
      createUpdateDiagramThemeCommand(blueprint, true),
      4000
    );
    expect(res.document.theme.pageBackground).toBe('#0F172A');

    const sketchPreset = BUILTIN_STYLE_PRESETS.find((p) => p.id === 'sketch')!;
    const presetRes = executeCommand(
      res.document,
      res.history,
      createApplyStylePresetToPageCommand(sketchPreset.style, true),
      5000
    );
    expect(presetRes.document.theme.sketchMode).toBe(true);
    const undonePreset = undoHistory(presetRes.document, presetRes.history);
    expect(undonePreset.document.theme.sketchMode).toBe(false);
    const redonePreset = redoHistory(undonePreset.document, undonePreset.history);
    expect(redonePreset.document.theme.sketchMode).toBe(true);

    // Metadata: altText, hyperlink, tooltip, customData
    const metaRes = executeCommand(
      redonePreset.document,
      redonePreset.history,
      createUpdateShapeMetadataCommand('s1', {
        altText: 'Langkah validasi utama',
        hyperlink: 'https://flowforge.app',
        tooltip: 'Klik untuk detail',
        customData: { owner: 'Tim Backend', slaMs: 120 },
      }),
      6000
    );
    const sMeta = metaRes.document.pages[0].layers[0].nodes[0] as ShapeNode;
    expect(sMeta.altText).toBe('Langkah validasi utama');
    expect(sMeta.data?.owner).toBe('Tim Backend');
  });
});
