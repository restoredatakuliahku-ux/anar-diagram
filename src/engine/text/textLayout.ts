import type { TextStyle } from '@/core/model/types';

export interface TextLayoutLine {
  text: string;
  isBullet: boolean;
}

export interface TextLayoutResult {
  lines: TextLayoutLine[];
  lineHeight: number;
  totalHeight: number;
}

export const DIAGRAM_FONT_FAMILIES = [
  'Inter',
  'JetBrains Mono',
  'Roboto',
  'Poppins',
  'Caveat',
  'system-ui',
];

/**
 * Normalizes diagram font family names identically across Canvas 2D and SVG export
 * so both render with the exact same browser font fallback chain.
 */
export function normalizeFontFamily(
  rawFamily: string | undefined,
  sketchMode = false
): string {
  const base = rawFamily?.trim() || (sketchMode ? 'Caveat' : 'Inter');
  if (base.includes(',')) return base;
  switch (base) {
    case 'Inter':
      return 'Inter, system-ui, sans-serif';
    case 'Roboto':
      return 'Roboto, system-ui, sans-serif';
    case 'Poppins':
      return 'Poppins, system-ui, sans-serif';
    case 'JetBrains Mono':
      return 'JetBrains Mono, ui-monospace, monospace';
    case 'Caveat':
      return 'Caveat, cursive';
    case 'system-ui':
      return 'system-ui, sans-serif';
    default:
      return `${base}, system-ui, sans-serif`;
  }
}

let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx;
  if (typeof document === 'undefined') {
    sharedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    // JSDOM returns null unless canvas package is mocked; verify measureText returns real > 0 width
    if (ctx && typeof ctx.measureText === 'function' && ctx.measureText('M').width > 0) {
      sharedMeasureCtx = ctx;
      return ctx;
    }
  } catch {
    // ignore in non-browser runtimes
  }
  sharedMeasureCtx = null;
  return null;
}

/**
 * Measures text width using the real browser Canvas 2D font metrics whenever available,
 * guaranteeing 100% identical line-wrapping between Canvas and SVG export.
 * Falls back to a calibrated character-width estimator in headless/JSDOM test environments.
 */
export function measureTextWidthExact(
  text: string,
  style: TextStyle | undefined,
  sketchMode = false
): number {
  const fontSize = style?.fontSize ?? 13;
  const isBold = style?.fontWeight === 'bold';
  const ctx = getMeasureContext();
  if (ctx) {
    const weight = isBold ? '700' : '400';
    const fontStyle = style?.fontStyle ?? 'normal';
    const family = normalizeFontFamily(style?.fontFamily, sketchMode);
    ctx.font = `${fontStyle} ${weight} ${fontSize}px ${family}`;
    return ctx.measureText(text).width;
  }
  return estimateTextWidth(text, fontSize, isBold);
}

/**
 * Deterministic text layout IR (ADR-0002):
 * Wraps paragraphs & simple bullet lists (`- item` / `* item`) using a pluggable width measurer
 * so Canvas 2D and SVG/PDF exporters break lines identically.
 */
export function layoutWrappedText(
  rawText: string,
  maxWidth: number,
  style: TextStyle | undefined,
  measureWidth: (text: string) => number
): TextLayoutResult {
  const fontSize = style?.fontSize ?? 13;
  const lineHeight = Math.round(fontSize * 1.35);
  const safeMaxW = Math.max(24, maxWidth);

  if (!rawText) {
    return { lines: [], lineHeight, totalHeight: 0 };
  }

  const paragraphs = rawText.split(/\r?\n/);
  const lines: TextLayoutLine[] = [];

  for (const para of paragraphs) {
    const bulletMatch = para.match(/^\s*[-*•]\s+(.*)$/);
    const isBullet = Boolean(bulletMatch);
    const body = bulletMatch ? `• ${bulletMatch[1]}` : para;

    if (!body.trim()) {
      lines.push({ text: '', isBullet: false });
      continue;
    }

    const words = body.split(/\s+/);
    let current = words[0];

    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureWidth(candidate) <= safeMaxW) {
        current = candidate;
      } else {
        lines.push({ text: current, isBullet });
        current = isBullet ? `  ${words[i]}` : words[i];
      }
    }
    lines.push({ text: current, isBullet });
  }

  return {
    lines,
    lineHeight,
    totalHeight: lines.length * lineHeight,
  };
}

/**
 * Calibrated text width estimator for non-canvas/headless contexts (unit tests, auto-fit height).
 */
export function estimateTextWidth(text: string, fontSize = 13, isBold = false): number {
  const boldMul = isBold ? 1.07 : 1.0;
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') units += 0.27;
    else if ('ilIjtfr1.,;:\'|!()[]'.includes(ch)) units += 0.34;
    else if ('mwMW@%'.includes(ch)) units += 0.8;
    else if (ch >= 'A' && ch <= 'Z') units += 0.64;
    else units += 0.51;
  }
  return units * fontSize * boldMul;
}

export function computeAutoFitShapeHeight(
  text: string,
  shapeWidth: number,
  style?: TextStyle,
  minHeight = 40
): number {
  const fontSize = style?.fontSize ?? 13;
  const isBold = style?.fontWeight === 'bold';
  const layout = layoutWrappedText(text, Math.max(24, shapeWidth - 16), style, (s) =>
    estimateTextWidth(s, fontSize, isBold)
  );
  return Math.max(minHeight, layout.totalHeight + 20);
}
