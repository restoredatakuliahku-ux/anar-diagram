import type { DiagramTheme, NodeStyle, StylePreset } from '@/core/model/types';

export const BUILTIN_STYLE_PRESETS: StylePreset[] = [
  {
    id: 'clean',
    name: 'Clean',
    style: {
      fill: '#EEF0FF',
      fillType: 'solid',
      stroke: '#4F46E5',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 8,
      shadow: false,
      opacity: 1,
    },
  },
  {
    id: 'sketch',
    name: 'Sketch',
    style: {
      fill: '#FEFCE8',
      fillType: 'solid',
      stroke: '#334155',
      strokeWidth: 1.8,
      strokeDash: 'solid',
      cornerRadius: 4,
      shadow: false,
      opacity: 1,
    },
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    style: {
      fill: '#1E3A8A',
      fillType: 'linear-gradient',
      stroke: '#60A5FA',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 4,
      shadow: false,
      opacity: 1,
    },
  },
  {
    id: 'pastel',
    name: 'Pastel',
    style: {
      fill: '#FCE7F3',
      fillType: 'solid',
      stroke: '#EC4899',
      strokeWidth: 1.25,
      strokeDash: 'solid',
      cornerRadius: 14,
      shadow: true,
      opacity: 1,
    },
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    style: {
      fill: '#F8FAFC',
      fillType: 'solid',
      stroke: '#1E293B',
      strokeWidth: 1.5,
      strokeDash: 'solid',
      cornerRadius: 2,
      shadow: false,
      opacity: 1,
    },
  },
];

export const BUILTIN_DIAGRAM_THEMES: DiagramTheme[] = [
  {
    id: 'clean',
    name: 'Clean Light',
    pageBackground: '#FFFFFF',
    sketchMode: false,
    defaultFontFamily: 'Inter',
    palette: ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#F43F5E', '#64748B', '#8B5CF6', '#14B8A6'],
  },
  {
    id: 'sketch-paper',
    name: 'Sketch Paper',
    pageBackground: '#FFFDF7',
    sketchMode: true,
    defaultFontFamily: 'Caveat',
    palette: ['#334155', '#0284C7', '#059669', '#D97706', '#E11D48', '#475569', '#7C3AED', '#0D9488'],
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    pageBackground: '#0F172A',
    sketchMode: false,
    defaultFontFamily: 'JetBrains Mono',
    palette: ['#60A5FA', '#38BDF8', '#34D399', '#FBBF24', '#FB7185', '#94A3B8', '#A78BFA', '#2DD4BF'],
  },
  {
    id: 'pastel',
    name: 'Pastel Soft',
    pageBackground: '#FDFCFE',
    sketchMode: false,
    defaultFontFamily: 'Poppins',
    palette: ['#818CF8', '#38BDF8', '#34D399', '#FBBF24', '#F472B6', '#94A3B8', '#C084FC', '#2DD4BF'],
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    pageBackground: '#FFFFFF',
    sketchMode: false,
    defaultFontFamily: 'Inter',
    palette: ['#111827', '#374151', '#4B5563', '#6B7280', '#9CA3AF', '#1F2937', '#111827', '#4B5563'],
  },
];

export function deriveGradientEndColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = Math.min(255, parseInt(clean.slice(0, 2), 16) + 34);
  const g = Math.min(255, parseInt(clean.slice(2, 4), 16) + 34);
  const b = Math.min(255, parseInt(clean.slice(4, 6), 16) + 34);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function getPresetStyle(presetId: string): NodeStyle | null {
  return BUILTIN_STYLE_PRESETS.find((p) => p.id === presetId)?.style ?? null;
}
