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
 * Heuristic text width measurer for non-canvas contexts (unit tests, auto-fit height calculation).
 */
export function estimateTextWidth(text: string, fontSize = 13, isBold = false): number {
  const factor = isBold ? 0.62 : 0.56;
  return text.length * fontSize * factor;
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
