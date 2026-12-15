import React, { useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useTranslation } from 'react-i18next';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  Bold,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  Italic,
  Paintbrush,
  Plus,
  RefreshCw,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react';
import type {
  ConnectorNode,
  ContainerNode,
  FlowForgeDocument,
  Page,
  ShapeNode,
} from '@/core/model/types';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { useEditorStore } from '@/core/store/useEditorStore';
import {
  createAlignNodesCommand,
  createPasteStyleCommand,
  createSameSizeNodesCommand,
  createUpdateGridCommand,
  createUpdateShapeGeometryCommand,
  type AlignMode,
} from '@/core/commands/nodeCommands';
import { createUpdateConnectorsCommand } from '@/core/commands/connectorCommands';
import { ARROW_MARKER_TYPES } from '@/engine/connectors/connectorGeometry';
import {
  createApplyStylePresetToPageCommand,
  createMoveNodesToLayerCommand,
  createUpdateDiagramThemeCommand,
  createUpdateNodesStyleCommand,
  createUpdatePageSizeCommand,
  createUpdateShapeImageCommand,
  createUpdateShapeMetadataCommand,
  createUpdateShapeTextCommand,
  getPageSizePresetDimensions,
  getShapeLayerId,
} from '@/core/commands/pageLayerCommands';
import {
  computeFittedImageSize,
  isImageShape,
  mimeTypeToExtension,
  probeImageDimensions,
  registerAssetBytes,
  resolveShapeImageDataUrl,
  type ImageFitMode,
} from '@/engine/io/assetCache';
import { computeContentHash, parseCustomSvgShape } from '@/engine/io/importSanitizer';
import {
  BUILTIN_DIAGRAM_THEMES,
  BUILTIN_STYLE_PRESETS,
} from '@/engine/styling/stylePresets';
import {
  computeAutoFitShapeHeight,
  DIAGRAM_FONT_FAMILIES,
} from '@/engine/text/textLayout';
import { getUmlClassData } from '@/engine/domains/umlClass';
import { getErdEntityData } from '@/engine/domains/erd';
import { ConnectorInspector } from '@/components/ConnectorInspector';
import { BufferedNumberInput } from '@/components/BufferedNumberInput';
import {
  ContainerInspector,
  ErdEntityInspector,
  UmlClassInspector,
} from '@/components/DomainInspector';

const PAGE_BG_SWATCHES = ['#FFFFFF', '#FFFDF5', '#F8FAFC', '#0F172A', '#1E3A8A'];
const SURROUND_BG_SWATCHES = ['#EEF0F4', '#E2E8F0', '#CBD5E1', '#1E293B', '#101216'];
const STROKE_WIDTH_PRESETS = [1, 1.5, 2, 3, 4];

function normalizeHexColor(raw: string, fallback = '#4F46E5'): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

const HexColorInput: React.FC<{
  value: string;
  disabled?: boolean;
  onChange: (hex: string) => void;
}> = ({ value, disabled, onChange }) => {
  const safeHex = normalizeHexColor(value, '#4F46E5');
  const [draft, setDraft] = useState(safeHex);

  React.useEffect(() => {
    setDraft(safeHex);
  }, [safeHex]);

  const commitDraft = () => {
    const clean = draft.startsWith('#') ? draft : `#${draft}`;
    if (/^#[0-9a-fA-F]{6}$/.test(clean) || /^#[0-9a-fA-F]{3}$/.test(clean)) {
      const normalized = normalizeHexColor(clean, safeHex);
      setDraft(normalized);
      onChange(normalized);
    } else {
      setDraft(safeHex);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <input
        type="color"
        disabled={disabled}
        value={safeHex}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-7 w-9 shrink-0 cursor-pointer rounded-control border border-border bg-app p-0.5 disabled:cursor-not-allowed disabled:opacity-45"
      />
      <input
        type="text"
        disabled={disabled}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft();
            e.currentTarget.blur();
          }
        }}
        maxLength={7}
        className="h-7 min-w-0 flex-1 rounded-control border border-border bg-app px-1.5 font-mono text-[11px] uppercase disabled:opacity-45"
      />
    </div>
  );
};

export interface PropertyInspectorProps {
  doc: FlowForgeDocument;
  activePage: Page | undefined;
  shapeMap: Map<string, ShapeNode>;
  selectedIds: string[];
  selectedShapes: ShapeNode[];
  selectedConnector: ConnectorNode | null;
  selectedConnectors?: ConnectorNode[];
  selectedContainer: ContainerNode | null;
  alignUnitCount?: number;
}

/**
 * Scrubbable numeric input (PRD 6.4): drag horizontally on the label to scrub value.
 */
const ScrubNumberInput: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step = 1, onChange }) => {
  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startVal = value;
    const onMove = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - startX) / 2) * step;
      let next = startVal + delta;
      if (min !== undefined) next = Math.max(min, next);
      if (max !== undefined) next = Math.min(max, next);
      onChange(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <label className="space-y-1">
      <span
        onPointerDown={handlePointerDown}
        title="Drag horizontal untuk scrub angka"
        className="block cursor-ew-resize select-none text-muted hover:text-primary"
      >
        {label}
      </span>
      <BufferedNumberInput
        min={min}
        max={max}
        step={step}
        roundDisplay
        value={value}
        onChange={onChange}
        className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono text-xs"
      />
    </label>
  );
};

export const PropertyInspector: React.FC<PropertyInspectorProps> = ({
  doc,
  activePage,
  shapeMap,
  selectedIds,
  selectedShapes,
  selectedConnector,
  selectedConnectors = [],
  selectedContainer,
  alignUnitCount = selectedShapes.length,
}) => {
  const { t } = useTranslation();
  const dispatch = useDocumentStore((s) => s.dispatch);
  const copiedStyle = useEditorStore((s) => s.copiedStyle);
  const formatPainterStyle = useEditorStore((s) => s.formatPainterStyle);
  const setFormatPainterStyle = useEditorStore((s) => s.setFormatPainterStyle);
  const showToast = useEditorStore((s) => s.showToast);

  const [newMetaKey, setNewMetaKey] = useState('');
  const [newMetaVal, setNewMetaVal] = useState('');
  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);

  const renderObjectAlignSection = (targetIds: string[], unitCount: number) => {
    const contextLabel =
      unitCount <= 1 ? 'Terhadap Halaman' : `Antar Objek (${unitCount} unit)`;
    const items: Array<{ mode: AlignMode; label: string; Icon: React.FC<{ className?: string }> }> = [
      { mode: 'left', label: 'Rata Kiri', Icon: AlignStartVertical },
      { mode: 'center', label: 'Rata Tengah (H)', Icon: AlignCenterVertical },
      { mode: 'right', label: 'Rata Kanan', Icon: AlignEndVertical },
      { mode: 'top', label: 'Rata Atas', Icon: AlignStartHorizontal },
      { mode: 'middle', label: 'Rata Tengah (V)', Icon: AlignCenterHorizontal },
      { mode: 'bottom', label: 'Rata Bawah', Icon: AlignEndHorizontal },
    ];
    return (
      <div className="space-y-1.5 rounded-control border border-border/80 bg-app/40 p-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-muted">Object Align</span>
          <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
            {contextLabel}
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {items.map(({ mode, label, Icon }) => (
            <button
              key={mode}
              type="button"
              title={`${label} (${contextLabel})`}
              aria-label={`Object ${label}`}
              onClick={() => dispatch(createAlignNodesCommand(targetIds, mode))}
              className="flex h-7 items-center justify-center rounded-control border border-border bg-panel text-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary"
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderBatchConnectorSection = (conns: ConnectorNode[], heading: string) => {
    const sample = conns[0];
    if (!sample) return null;
    const ids = conns.map((c) => c.id);
    return (
      <div className="space-y-2 rounded-control border border-border/80 bg-app/40 p-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-muted">{heading}</span>
          <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
            {conns.length}
          </span>
        </div>
        <div className="space-y-1">
          <span className="text-[11px] text-muted">Warna Garis</span>
          <HexColorInput
            value={sample.style.stroke ?? '#64748B'}
            onChange={(hex) =>
              dispatch(createUpdateConnectorsCommand(ids, { style: { stroke: hex } }))
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] text-muted">Tebal (px)</span>
            <BufferedNumberInput
              min={0.5}
              max={12}
              step={0.5}
              value={sample.style.strokeWidth ?? 1.5}
              onChange={(strokeWidth) =>
                dispatch(createUpdateConnectorsCommand(ids, { style: { strokeWidth } }))
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-muted">Pola Garis</span>
            <select
              value={sample.style.strokeDash ?? 'solid'}
              onChange={(e) =>
                dispatch(
                  createUpdateConnectorsCommand(ids, {
                    style: {
                      strokeDash: e.target.value as 'solid' | 'dashed' | 'dotted',
                    },
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-1.5"
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dash</option>
              <option value="dotted">Dot</option>
            </select>
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] text-muted">Routing Konektor</span>
          <select
            value={sample.routing}
            onChange={(e) =>
              dispatch(
                createUpdateConnectorsCommand(ids, {
                  routing: e.target.value as ConnectorNode['routing'],
                })
              )
            }
            className="h-7 w-full rounded-control border border-border bg-app px-1.5"
          >
            <option value="orthogonal">Orthogonal (Siku)</option>
            <option value="straight">Straight (Lurus)</option>
            <option value="curved">Curved (Lengkung)</option>
            <option value="free">Free (Bebas)</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] text-muted">Ujung Awal</span>
            <select
              value={sample.arrowStart}
              onChange={(e) =>
                dispatch(
                  createUpdateConnectorsCommand(ids, { arrowStart: e.target.value })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-1.5"
            >
              {ARROW_MARKER_TYPES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-muted">Ujung Akhir</span>
            <select
              value={sample.arrowEnd}
              onChange={(e) =>
                dispatch(
                  createUpdateConnectorsCommand(ids, { arrowEnd: e.target.value })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-1.5"
            >
              {ARROW_MARKER_TYPES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    );
  };

  if (selectedConnector) {
    return <ConnectorInspector connector={selectedConnector} shapeMap={shapeMap} />;
  }

  if (selectedContainer) {
    return <ContainerInspector container={selectedContainer} />;
  }

  if (selectedShapes.length === 0 && selectedConnectors.length > 0) {
    return (
      <div className="space-y-3 text-xs">
        <div className="rounded-control bg-primary-soft px-2.5 py-2 font-medium text-primary">
          {selectedConnectors.length} konektor dipilih
        </div>
        {renderBatchConnectorSection(selectedConnectors, 'Gaya Konektor (Massal)')}
      </div>
    );
  }

  // Empty selection -> Canvas, Surround, Grid, Page & Diagram Theme Settings (Phase 18)
  if (selectedShapes.length === 0) {
    const currentPageBg = doc.theme.pageBackground || '#FFFFFF';
    const currentSurround = doc.theme.canvasSurroundColor;
    const currentGridColor = activePage?.grid.color;

    return (
      <div className="space-y-4 text-xs">
        {/* Warna Kanvas & Sekitar Kanvas */}
        <div className="space-y-2.5">
          <div className="font-semibold text-muted">Tampilan & Warna Kanvas</div>

          <div className="space-y-1">
            <span className="text-muted">Warna Latar Kanvas (Kertas)</span>
            <HexColorInput
              value={currentPageBg}
              onChange={(hex) =>
                dispatch(
                  createUpdateDiagramThemeCommand(
                    { ...doc.theme, pageBackground: hex },
                    false
                  )
                )
              }
            />
            <div className="flex items-center gap-1 pt-0.5">
              {PAGE_BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() =>
                    dispatch(
                      createUpdateDiagramThemeCommand(
                        { ...doc.theme, pageBackground: hex },
                        false
                      )
                    )
                  }
                  style={{ backgroundColor: hex }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    currentPageBg.toUpperCase() === hex
                      ? 'border-primary ring-1 ring-primary'
                      : 'border-border'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted">Warna Sekitar Kanvas</span>
              {currentSurround && (
                <button
                  type="button"
                  onClick={() =>
                    dispatch(
                      createUpdateDiagramThemeCommand(
                        { ...doc.theme, canvasSurroundColor: undefined },
                        false
                      )
                    )
                  }
                  className="text-[10px] text-primary hover:underline"
                >
                  Reset Auto
                </button>
              )}
            </div>
            <HexColorInput
              value={currentSurround ?? '#EEF0F4'}
              onChange={(hex) =>
                dispatch(
                  createUpdateDiagramThemeCommand(
                    { ...doc.theme, canvasSurroundColor: hex },
                    false
                  )
                )
              }
            />
            <div className="flex items-center gap-1 pt-0.5">
              {SURROUND_BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() =>
                    dispatch(
                      createUpdateDiagramThemeCommand(
                        { ...doc.theme, canvasSurroundColor: hex },
                        false
                      )
                    )
                  }
                  style={{ backgroundColor: hex }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    currentSurround?.toUpperCase() === hex
                      ? 'border-primary ring-1 ring-primary'
                      : 'border-border'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Pengaturan Halaman & Grid */}
        {activePage && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="font-semibold text-muted">{t('inspector.pageSettings')}</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-muted">Ukuran</span>
                <select
                  value={activePage.size.preset}
                  onChange={(e) => {
                    const preset = e.target.value as 'A4' | 'A3' | 'Letter' | 'Custom';
                    if (preset === 'Custom') {
                      dispatch(createUpdatePageSizeCommand({ preset }));
                    } else {
                      const dims = getPageSizePresetDimensions(
                        preset,
                        activePage.size.orientation
                      );
                      dispatch(createUpdatePageSizeCommand({ preset, ...dims }));
                    }
                  }}
                  className="h-7 w-full rounded-control border border-border bg-app px-1.5"
                >
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                  <option value="Letter">Letter</option>
                  <option value="Custom">Custom</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-muted">Orientasi</span>
                <select
                  value={activePage.size.orientation}
                  onChange={(e) => {
                    const orientation = e.target.value as 'portrait' | 'landscape';
                    if (activePage.size.preset !== 'Custom') {
                      const dims = getPageSizePresetDimensions(
                        activePage.size.preset,
                        orientation
                      );
                      dispatch(createUpdatePageSizeCommand({ orientation, ...dims }));
                    } else {
                      dispatch(createUpdatePageSizeCommand({ orientation }));
                    }
                  }}
                  className="h-7 w-full rounded-control border border-border bg-app px-1.5"
                >
                  <option value="landscape">Landscape</option>
                  <option value="portrait">Portrait</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-muted">Lebar (px)</span>
                <BufferedNumberInput
                  min={200}
                  max={8000}
                  step={10}
                  roundDisplay
                  value={activePage.size.width}
                  onChange={(width) =>
                    dispatch(createUpdatePageSizeCommand({ preset: 'Custom', width }))
                  }
                  className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted">Tinggi (px)</span>
                <BufferedNumberInput
                  min={200}
                  max={8000}
                  step={10}
                  roundDisplay
                  value={activePage.size.height}
                  onChange={(height) =>
                    dispatch(createUpdatePageSizeCommand({ preset: 'Custom', height }))
                  }
                  className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono text-xs"
                />
              </label>
            </div>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={activePage.size.showBounds}
                onChange={(e) =>
                  dispatch(
                    createUpdatePageSizeCommand({ showBounds: e.target.checked })
                  )
                }
              />
              <span>Tampilkan batas halaman cetak</span>
            </label>

            {/* Grid Settings */}
            <div className="space-y-2 border-t border-border/70 pt-2">
              <div className="font-semibold text-muted">Pengaturan Grid</div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={activePage.grid.visible}
                    onChange={(e) =>
                      dispatch(createUpdateGridCommand({ visible: e.target.checked }))
                    }
                  />
                  <span>Tampil</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={activePage.grid.snap}
                    onChange={(e) =>
                      dispatch(createUpdateGridCommand({ snap: e.target.checked }))
                    }
                  />
                  <span>Snap</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-muted">Tipe Grid</span>
                  <select
                    value={activePage.grid.type}
                    onChange={(e) =>
                      dispatch(
                        createUpdateGridCommand({
                          type: e.target.value as 'dot' | 'line',
                        })
                      )
                    }
                    className="h-7 w-full rounded-control border border-border bg-app px-1.5"
                  >
                    <option value="dot">Titik (Dot)</option>
                    <option value="line">Garis (Line)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted">Ukuran (px)</span>
                  <BufferedNumberInput
                    min={4}
                    max={100}
                    step={2}
                    roundDisplay
                    value={activePage.grid.size}
                    onChange={(size) => dispatch(createUpdateGridCommand({ size }))}
                    className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono text-xs"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted">Warna Grid</span>
                  {currentGridColor && (
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(createUpdateGridCommand({ color: undefined }))
                      }
                      className="text-[10px] text-primary hover:underline"
                    >
                      Reset Auto
                    </button>
                  )}
                </div>
                <HexColorInput
                  value={currentGridColor ?? '#94A3B8'}
                  onChange={(hex) => dispatch(createUpdateGridCommand({ color: hex }))}
                />
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-border pt-3">
          <div className="font-semibold text-muted">{t('inspector.diagramTheme')}</div>
          <p className="text-[11px] text-muted">
            Independen dari tema UI agar hasil ekspor selalu konsisten.
          </p>
          <div className="space-y-1.5">
            {BUILTIN_DIAGRAM_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                onClick={() => {
                  dispatch(createUpdateDiagramThemeCommand(theme, true));
                  showToast(`Tema diagram: ${theme.name}`);
                }}
                className={`flex w-full items-center justify-between rounded-control border px-2 py-1.5 text-left ${
                  doc.theme.id === theme.id
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border hover:bg-primary-soft/50'
                }`}
              >
                <span className="font-medium">{theme.name}</span>
                <div className="flex gap-0.5">
                  {theme.palette.slice(0, 4).map((c) => (
                    <span
                      key={c}
                      style={{ backgroundColor: c }}
                      className="h-3 w-3 rounded-full"
                    />
                  ))}
                </div>
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              checked={Boolean(doc.theme.sketchMode)}
              onChange={(e) =>
                dispatch(
                  createUpdateDiagramThemeCommand(
                    { ...doc.theme, sketchMode: e.target.checked },
                    false
                  )
                )
              }
            />
            <span>Mode Sketsa (Hand-drawn)</span>
          </label>
        </div>

        <div className="space-y-1.5 border-t border-border pt-3">
          <div className="font-semibold text-muted">Style Preset (Semua Shape)</div>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILTIN_STYLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  dispatch(
                    createApplyStylePresetToPageCommand(
                      preset.style,
                      preset.id === 'sketch'
                    )
                  );
                  showToast(`Preset ${preset.name} diterapkan`);
                }}
                className="rounded-control border border-border px-2 py-1 text-left hover:border-primary hover:bg-primary-soft"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Multi-selection panel (Phase 18: full batch Fill & Border styling)
  if (selectedShapes.length > 1) {
    const sample = selectedShapes[0];
    const sampleHasFill =
      sample.style.fillType !== 'none' && sample.style.fill !== 'transparent';
    const sampleHasBorder =
      (sample.style.strokeWidth ?? 1.5) > 0 && sample.style.stroke !== 'transparent';

    return (
      <div className="space-y-3 text-xs">
        <div className="rounded-control bg-primary-soft px-2.5 py-2 font-medium text-primary">
          {t('inspector.multiSelection', { count: selectedShapes.length })}
        </div>

        {renderObjectAlignSection(selectedIds, alignUnitCount)}

        <div className="space-y-2 rounded-control border border-border/80 bg-app/40 p-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted">Fill (Massal)</span>
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateNodesStyleCommand(selectedIds, {
                    fillType: sampleHasFill ? 'none' : 'solid',
                    fill: sampleHasFill ? 'transparent' : (sample.style.fill || '#EEF0FF'),
                  })
                )
              }
              className="text-[10px] font-medium text-primary hover:underline"
            >
              {sampleHasFill ? 'Tanpa Fill' : 'Aktifkan Fill'}
            </button>
          </div>
          <HexColorInput
            value={sample.style.fill ?? '#EEF0FF'}
            disabled={!sampleHasFill}
            onChange={(hex) =>
              dispatch(
                createUpdateNodesStyleCommand(selectedIds, {
                  fill: hex,
                  fillType: 'solid',
                })
              )
            }
          />
        </div>

        <div className="space-y-2 rounded-control border border-border/80 bg-app/40 p-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted">Border / Garis (Massal)</span>
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateNodesStyleCommand(selectedIds, {
                    strokeWidth: sampleHasBorder ? 0 : 1.5,
                    stroke: sampleHasBorder
                      ? 'transparent'
                      : (sample.style.stroke && sample.style.stroke !== 'transparent'
                          ? sample.style.stroke
                          : '#4F46E5'),
                  })
                )
              }
              className="text-[10px] font-medium text-primary hover:underline"
            >
              {sampleHasBorder ? 'Tanpa Border' : 'Aktifkan Border'}
            </button>
          </div>
          <HexColorInput
            value={sample.style.stroke ?? '#4F46E5'}
            disabled={!sampleHasBorder}
            onChange={(hex) =>
              dispatch(
                createUpdateNodesStyleCommand(selectedIds, {
                  stroke: hex,
                  strokeWidth:
                    (sample.style.strokeWidth ?? 0) === 0 ? 1.5 : sample.style.strokeWidth,
                })
              )
            }
          />
          <div className="grid grid-cols-2 gap-1.5">
            <BufferedNumberInput
              min={0}
              max={12}
              step={0.5}
              value={sample.style.strokeWidth ?? 1.5}
              onChange={(strokeWidth) =>
                dispatch(createUpdateNodesStyleCommand(selectedIds, { strokeWidth }))
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono"
            />
            <select
              value={sample.style.strokeDash ?? 'solid'}
              onChange={(e) =>
                dispatch(
                  createUpdateNodesStyleCommand(selectedIds, {
                    strokeDash: e.target.value as 'solid' | 'dashed' | 'dotted',
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-1.5"
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dash</option>
              <option value="dotted">Dot</option>
            </select>
          </div>
        </div>

        {selectedConnectors.length > 0 &&
          renderBatchConnectorSection(selectedConnectors, 'Gaya Konektor dalam Grup')}

        <button
          type="button"
          onClick={() => dispatch(createSameSizeNodesCommand(selectedIds, 'both'))}
          className="h-7 w-full rounded-control border border-border hover:bg-primary-soft"
        >
          Same Size (W & H)
        </button>
        <div className="space-y-1.5 border-t border-border pt-2">
          <span className="text-muted">Style Preset</span>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILTIN_STYLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  dispatch(createUpdateNodesStyleCommand(selectedIds, preset.style))
                }
                className="rounded-control border border-border px-2 py-1 text-left hover:bg-primary-soft"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Single Shape 4-Tab Inspector: Style | Text | Arrange | Data
  const shape = selectedShapes[0];
  const umlClass = getUmlClassData(shape);
  const erdEntity = getErdEntityData(shape);
  const currentLayerId = getShapeLayerId(doc, shape.id) ?? activePage?.layers[0]?.id ?? '';
  const customEntries = Object.entries(shape.data ?? {}).filter(
    ([k]) =>
      !['domain', 'stereotype', 'className', 'attributes', 'methods', 'showAttributes', 'showMethods', 'tableName', 'columns'].includes(k)
  );

  return (
    <div className="space-y-3 text-xs">
      {umlClass && (
        <div className="border-b border-border pb-3">
          <UmlClassInspector shape={shape} data={umlClass} />
        </div>
      )}
      {erdEntity && (
        <div className="border-b border-border pb-3">
          <ErdEntityInspector shape={shape} data={erdEntity} />
        </div>
      )}

      <Tabs.Root defaultValue="style" className="flex flex-col">
        <Tabs.List className="mb-3 grid grid-cols-4 rounded-control bg-app p-0.5 text-[11px]">
          <Tabs.Trigger
            value="style"
            className="rounded-[5px] py-1 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
          >
            Style
          </Tabs.Trigger>
          <Tabs.Trigger
            value="text"
            className="rounded-[5px] py-1 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
          >
            Text
          </Tabs.Trigger>
          <Tabs.Trigger
            value="arrange"
            className="rounded-[5px] py-1 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
          >
            Arrange
          </Tabs.Trigger>
          <Tabs.Trigger
            value="data"
            className="rounded-[5px] py-1 font-medium text-muted data-[state=active]:bg-panel data-[state=active]:text-primary data-[state=active]:shadow-sm"
          >
            Data
          </Tabs.Trigger>
        </Tabs.List>

        {/* STYLE TAB */}
        <Tabs.Content value="style" className="space-y-3 outline-none">
          {isImageShape(shape) &&
            (() => {
              const imgData = (shape.data ?? {}) as Record<string, unknown>;
              const previewUrl = resolveShapeImageDataUrl(shape);
              const fit = (imgData.imageFit as ImageFitMode) ?? 'contain';
              const natW = Number(imgData.naturalWidth ?? shape.w);
              const natH = Number(imgData.naturalHeight ?? shape.h);
              const showCaption = Boolean(imgData.showCaption);
              const captionText =
                typeof imgData.caption === 'string'
                  ? imgData.caption
                  : typeof imgData.fileName === 'string'
                    ? imgData.fileName
                    : '';

              const handleReplaceImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml') {
                  const parsed = parseCustomSvgShape(await file.text());
                  const svgBytes = new TextEncoder().encode(parsed.sanitizedSvg);
                  const hash = computeContentHash(svgBytes);
                  const cached = registerAssetBytes(
                    hash,
                    svgBytes,
                    'image/svg+xml',
                    parsed.width,
                    parsed.height
                  );
                  dispatch(
                    createUpdateShapeImageCommand(
                      shape.id,
                      {
                        dataPatch: {
                          domain: 'image',
                          imageAssetHash: hash,
                          importedSvgHash: hash,
                          imageDataUrl: cached.dataUrl,
                          mimeType: 'image/svg+xml',
                          naturalWidth: parsed.width,
                          naturalHeight: parsed.height,
                          fileName: file.name,
                          customPaths: parsed.pathStrings,
                        },
                        asset: {
                          hash,
                          mimeType: 'image/svg+xml',
                          path: `assets/${hash}.svg`,
                          byteSize: svgBytes.byteLength,
                          width: parsed.width,
                          height: parsed.height,
                        },
                      },
                      'Replace SVG image'
                    )
                  );
                } else {
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  const mimeType = file.type || 'image/png';
                  const hash = computeContentHash(bytes);
                  const cached = registerAssetBytes(hash, bytes, mimeType);
                  const nat = await probeImageDimensions(cached.dataUrl);
                  const ext = mimeTypeToExtension(mimeType);
                  dispatch(
                    createUpdateShapeImageCommand(
                      shape.id,
                      {
                        dataPatch: {
                          domain: 'image',
                          imageAssetHash: hash,
                          imageDataUrl: cached.dataUrl,
                          mimeType,
                          naturalWidth: nat.width,
                          naturalHeight: nat.height,
                          fileName: file.name,
                        },
                        asset: {
                          hash,
                          mimeType,
                          path: `assets/${hash}.${ext}`,
                          byteSize: bytes.byteLength,
                          width: nat.width,
                          height: nat.height,
                        },
                      },
                      'Replace image'
                    )
                  );
                }
                showToast(`Gambar "${file.name}" diperbarui`);
              };

              return (
                <div className="space-y-2 rounded-card border border-primary/30 bg-primary-soft/25 p-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 font-semibold text-primary">
                      <ImageIcon className="h-3.5 w-3.5" />
                      Pratinjau Gambar
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      {Math.round(natW)}×{Math.round(natH)}
                    </span>
                  </div>

                  {previewUrl && (
                    <div className="flex h-24 items-center justify-center overflow-hidden rounded-control border border-border bg-white p-1">
                      <img
                        src={previewUrl}
                        alt={captionText || 'Preview'}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1">
                    {(['contain', 'cover', 'stretch'] as ImageFitMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          dispatch(
                            createUpdateShapeImageCommand(shape.id, {
                              dataPatch: { imageFit: mode },
                            })
                          )
                        }
                        className={`h-6 rounded-control border text-[11px] capitalize ${
                          fit === mode
                            ? 'border-primary bg-primary text-white'
                            : 'border-border bg-panel hover:bg-primary-soft'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            shapeType: 'rect',
                            style: { cornerRadius: 0 },
                          })
                        )
                      }
                      className="h-6 rounded-control border border-border bg-panel text-[10px] hover:bg-primary-soft"
                    >
                      Persegi
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            shapeType: 'rounded',
                            style: { cornerRadius: 14 },
                          })
                        )
                      }
                      className="h-6 rounded-control border border-border bg-panel text-[10px] hover:bg-primary-soft"
                    >
                      Membulat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            shapeType: 'ellipse',
                            dataPatch: { imageFit: 'cover' },
                          })
                        )
                      }
                      className="h-6 rounded-control border border-border bg-panel text-[10px] hover:bg-primary-soft"
                    >
                      Lingkaran
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const fitted = computeFittedImageSize(natW, natH, Math.max(shape.w, shape.h));
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            w: fitted.w,
                            h: fitted.h,
                            aspectLocked: true,
                          })
                        );
                      }}
                      className="h-7 rounded-control border border-border bg-panel px-2 text-[11px] hover:bg-primary-soft"
                    >
                      Reset Rasio
                    </button>
                    <button
                      type="button"
                      onClick={() => replaceImageInputRef.current?.click()}
                      className="flex h-7 items-center justify-center gap-1 rounded-control border border-border bg-panel px-2 text-[11px] hover:bg-primary-soft"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Ganti Gambar
                    </button>
                  </div>

                  <label className="flex items-center gap-1.5 pt-0.5">
                    <input
                      type="checkbox"
                      checked={showCaption}
                      onChange={(e) =>
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            dataPatch: { showCaption: e.target.checked },
                          })
                        )
                      }
                    />
                    <span>Tampilkan caption di bawah</span>
                  </label>
                  {showCaption && (
                    <input
                      type="text"
                      value={captionText}
                      placeholder="Caption gambar..."
                      onChange={(e) =>
                        dispatch(
                          createUpdateShapeImageCommand(shape.id, {
                            dataPatch: { caption: e.target.value },
                          })
                        )
                      }
                      className="h-7 w-full rounded-control border border-border bg-app px-2"
                    />
                  )}
                  <input
                    ref={replaceImageInputRef}
                    type="file"
                    accept=".svg,.png,.jpg,.jpeg,.webp,.gif,image/*"
                    onChange={(e) => void handleReplaceImage(e)}
                    className="hidden"
                  />
                </div>
              );
            })()}

          {/* Fill Section (Phase 18) */}
          {(() => {
            const hasFill =
              shape.style.fillType !== 'none' && shape.style.fill !== 'transparent';
            const hasBorder =
              (shape.style.strokeWidth ?? 1.5) > 0 &&
              shape.style.stroke !== 'transparent';
            return (
              <>
                <div className="space-y-2 rounded-control border border-border/80 bg-app/35 p-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-muted">Fill</span>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateNodesStyleCommand([shape.id], {
                            fillType: hasFill ? 'none' : 'solid',
                            fill: hasFill
                              ? 'transparent'
                              : (shape.style.fill && shape.style.fill !== 'transparent'
                                  ? shape.style.fill
                                  : '#EEF0FF'),
                          })
                        )
                      }
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        hasFill
                          ? 'bg-primary-soft text-primary'
                          : 'bg-panel text-muted hover:text-ink'
                      }`}
                    >
                      {hasFill ? 'Aktif' : 'Tanpa Fill'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="Tipe Fill"
                      value={shape.style.fillType ?? 'solid'}
                      onChange={(e) =>
                        dispatch(
                          createUpdateNodesStyleCommand([shape.id], {
                            fillType: e.target.value as ShapeNode['style']['fillType'],
                          })
                        )
                      }
                      className="h-7 w-full rounded-control border border-border bg-app px-1.5"
                    >
                      <option value="solid">Solid</option>
                      <option value="linear-gradient">Linear Grad</option>
                      <option value="radial-gradient">Radial Grad</option>
                      {isImageShape(shape) && <option value="image">Image</option>}
                      <option value="none">None</option>
                    </select>
                    <HexColorInput
                      value={shape.style.fill ?? '#EEF0FF'}
                      disabled={!hasFill}
                      onChange={(hex) =>
                        dispatch(
                          createUpdateNodesStyleCommand([shape.id], {
                            fill: hex,
                            fillType:
                              shape.style.fillType === 'none'
                                ? 'solid'
                                : (shape.style.fillType ?? 'solid'),
                          })
                        )
                      }
                    />
                  </div>

                  {/* Quick Fill Palette Swatches */}
                  <div className="flex flex-wrap items-center gap-1">
                    {doc.theme.palette.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          dispatch(
                            createUpdateNodesStyleCommand([shape.id], {
                              fill: `${hex}26`,
                              stroke: hex,
                              strokeWidth:
                                (shape.style.strokeWidth ?? 0) === 0
                                  ? 1.5
                                  : shape.style.strokeWidth,
                              fillType: 'solid',
                            })
                          )
                        }
                        style={{ backgroundColor: hex }}
                        className="h-4 w-4 rounded-full border border-border transition-transform hover:scale-110"
                        title={`Terapkan aksen ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                {/* Border / Line Section (Phase 18) */}
                <div className="space-y-2 rounded-control border border-border/80 bg-app/35 p-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-muted">Border / Garis</span>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch(
                          createUpdateNodesStyleCommand([shape.id], {
                            strokeWidth: hasBorder ? 0 : 1.5,
                            stroke: hasBorder
                              ? 'transparent'
                              : (shape.style.stroke && shape.style.stroke !== 'transparent'
                                  ? shape.style.stroke
                                  : '#4F46E5'),
                          })
                        )
                      }
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        hasBorder
                          ? 'bg-primary-soft text-primary'
                          : 'bg-panel text-muted hover:text-ink'
                      }`}
                    >
                      {hasBorder ? 'Aktif' : 'Tanpa Border'}
                    </button>
                  </div>

                  <HexColorInput
                    value={shape.style.stroke ?? '#4F46E5'}
                    disabled={!hasBorder}
                    onChange={(hex) =>
                      dispatch(
                        createUpdateNodesStyleCommand([shape.id], {
                          stroke: hex,
                          strokeWidth:
                            (shape.style.strokeWidth ?? 0) === 0
                              ? 1.5
                              : shape.style.strokeWidth,
                        })
                      )
                    }
                  />

                  <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
                    <div className="flex items-center gap-1">
                      {STROKE_WIDTH_PRESETS.map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() =>
                            dispatch(
                              createUpdateNodesStyleCommand([shape.id], {
                                strokeWidth: w,
                                stroke:
                                  !shape.style.stroke || shape.style.stroke === 'transparent'
                                    ? '#4F46E5'
                                    : shape.style.stroke,
                              })
                            )
                          }
                          className={`h-6 flex-1 rounded border font-mono text-[10px] ${
                            (shape.style.strokeWidth ?? 1.5) === w
                              ? 'border-primary bg-primary-soft text-primary'
                              : 'border-border bg-panel text-muted hover:text-ink'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                    <BufferedNumberInput
                      min={0}
                      max={12}
                      step={0.5}
                      value={shape.style.strokeWidth ?? 1.5}
                      onChange={(strokeWidth) =>
                        dispatch(
                          createUpdateNodesStyleCommand([shape.id], {
                            strokeWidth,
                            stroke:
                              strokeWidth > 0 &&
                              (!shape.style.stroke || shape.style.stroke === 'transparent')
                                ? '#4F46E5'
                                : shape.style.stroke,
                          })
                        )
                      }
                      className="h-6 w-12 rounded-control border border-border bg-app px-1.5 font-mono text-[11px]"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {(['solid', 'dashed', 'dotted'] as const).map((dash) => (
                      <button
                        key={dash}
                        type="button"
                        onClick={() =>
                          dispatch(
                            createUpdateNodesStyleCommand([shape.id], { strokeDash: dash })
                          )
                        }
                        className={`h-6 rounded-control border text-[11px] capitalize ${
                          (shape.style.strokeDash ?? 'solid') === dash
                            ? 'border-primary bg-primary-soft font-medium text-primary'
                            : 'border-border bg-panel text-muted hover:text-ink'
                        }`}
                      >
                        {dash === 'dashed' ? 'Dash' : dash === 'dotted' ? 'Dot' : 'Solid'}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}

          <label className="block space-y-1">
            <span className="flex justify-between text-muted">
              <span>Opacity</span>
              <span className="font-mono">
                {Math.round((shape.style.opacity ?? 1) * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round((shape.style.opacity ?? 1) * 100)}
              onChange={(e) =>
                dispatch(
                  createUpdateNodesStyleCommand([shape.id], {
                    opacity: Number(e.target.value) / 100,
                  })
                )
              }
              className="w-full accent-primary"
            />
          </label>

          <label className="block space-y-1">
            <span className="flex justify-between text-muted">
              <span>{t('inspector.cornerRadius')}</span>
              <span className="font-mono">{Math.round(shape.style.cornerRadius ?? 0)} px</span>
            </span>
            <input
              type="range"
              min={0}
              max={Math.floor(Math.min(shape.w, shape.h) / 2)}
              value={Math.round(shape.style.cornerRadius ?? 0)}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeGeometryCommand(shape.id, {
                    cornerRadius: Number(e.target.value),
                  })
                )
              }
              className="w-full accent-primary"
            />
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(shape.style.shadow)}
              onChange={(e) =>
                dispatch(
                  createUpdateNodesStyleCommand([shape.id], { shadow: e.target.checked })
                )
              }
            />
            <span>Shadow</span>
          </label>

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFormatPainterStyle(shape.style);
                showToast('Format Painter aktif — klik shape target');
              }}
              className={`flex h-7 flex-1 items-center justify-center gap-1 rounded-control border ${
                formatPainterStyle
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border hover:bg-primary-soft'
              }`}
            >
              <Paintbrush className="h-3.5 w-3.5" />
              Format Painter
            </button>
            <button
              type="button"
              disabled={!copiedStyle}
              onClick={() =>
                copiedStyle &&
                dispatch(createPasteStyleCommand([shape.id], copiedStyle))
              }
              className="flex h-7 flex-1 items-center justify-center rounded-control border border-border hover:bg-primary-soft disabled:opacity-40"
            >
              {t('inspector.pasteStyle')}
            </button>
          </div>
        </Tabs.Content>

        {/* TEXT TAB */}
        <Tabs.Content value="text" className="space-y-3 outline-none">
          <div className="grid grid-cols-3 gap-1.5">
            <label className="col-span-2 space-y-1">
              <span className="text-muted">Font</span>
              <select
                value={shape.text?.fontFamily ?? 'Inter'}
                onChange={(e) =>
                  dispatch(
                    createUpdateShapeTextCommand(shape.id, { fontFamily: e.target.value })
                  )
                }
                className="h-7 w-full rounded-control border border-border bg-app px-1.5"
              >
                {DIAGRAM_FONT_FAMILIES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-muted">Ukuran</span>
              <BufferedNumberInput
                min={6}
                max={120}
                step={1}
                list="nodo-font-size-presets"
                ariaLabel="Ukuran Font"
                value={shape.text?.fontSize ?? 13}
                onChange={(fontSize) =>
                  dispatch(createUpdateShapeTextCommand(shape.id, { fontSize }))
                }
                className="h-7 w-full rounded-control border border-border bg-app px-1.5 font-mono"
              />
              <datalist id="nodo-font-size-presets">
                {[8, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72].map((sz) => (
                  <option key={sz} value={sz} />
                ))}
              </datalist>
            </label>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    fontWeight: shape.text?.fontWeight === 'bold' ? 'normal' : 'bold',
                  })
                )
              }
              className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
                shape.text?.fontWeight === 'bold' ? 'bg-primary-soft text-primary' : ''
              }`}
              title="Bold"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    fontStyle: shape.text?.fontStyle === 'italic' ? 'normal' : 'italic',
                  })
                )
              }
              className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
                shape.text?.fontStyle === 'italic' ? 'bg-primary-soft text-primary' : ''
              }`}
              title="Italic"
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    textDecoration:
                      shape.text?.textDecoration === 'underline' ? 'none' : 'underline',
                  })
                )
              }
              className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
                shape.text?.textDecoration === 'underline'
                  ? 'bg-primary-soft text-primary'
                  : ''
              }`}
              title="Underline"
            >
              <Underline className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    textDecoration:
                      shape.text?.textDecoration === 'line-through'
                        ? 'none'
                        : 'line-through',
                  })
                )
              }
              className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
                shape.text?.textDecoration === 'line-through'
                  ? 'bg-primary-soft text-primary'
                  : ''
              }`}
              title="Strikethrough"
            >
              <Strikethrough className="h-3.5 w-3.5" />
            </button>
            <input
              type="color"
              value={shape.text?.color ?? '#1B1F27'}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, { color: e.target.value })
                )
              }
              className="ml-auto h-7 w-10 cursor-pointer rounded-control border border-border bg-app p-0.5"
              title="Warna teks"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() =>
                    dispatch(createUpdateShapeTextCommand(shape.id, { alignH: al }))
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-control border border-border ${
                    (shape.text?.alignH ?? 'center') === al
                      ? 'bg-primary-soft text-primary'
                      : ''
                  }`}
                >
                  {al === 'left' ? (
                    <AlignLeft className="h-3.5 w-3.5" />
                  ) : al === 'right' ? (
                    <AlignRight className="h-3.5 w-3.5" />
                  ) : (
                    <AlignCenter className="h-3.5 w-3.5" />
                  )}
                </button>
              ))}
            </div>
            <select
              value={shape.text?.alignV ?? 'middle'}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    alignV: e.target.value as 'top' | 'middle' | 'bottom',
                  })
                )
              }
              className="h-7 rounded-control border border-border bg-app px-1.5"
            >
              <option value="top">Atas</option>
              <option value="middle">Tengah</option>
              <option value="bottom">Bawah</option>
            </select>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={shape.text?.rotateWithShape !== false}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeTextCommand(shape.id, {
                    rotateWithShape: e.target.checked,
                  })
                )
              }
            />
            <span>Rotasi teks mengikuti shape</span>
          </label>

          <button
            type="button"
            onClick={() => {
              const nextH = computeAutoFitShapeHeight(
                shape.text?.content ?? '',
                shape.w,
                shape.text
              );
              dispatch(createUpdateShapeGeometryCommand(shape.id, { h: nextH }));
            }}
            className="h-7 w-full rounded-control border border-border hover:bg-primary-soft"
          >
            Auto-fit tinggi ke teks
          </button>
        </Tabs.Content>

        {/* ARRANGE TAB */}
        <Tabs.Content value="arrange" className="space-y-3 outline-none">
          {renderObjectAlignSection([shape.id], 1)}

          <div className="grid grid-cols-2 gap-2">
            <ScrubNumberInput
              label="X"
              value={shape.x}
              onChange={(v) =>
                dispatch(createUpdateShapeGeometryCommand(shape.id, { x: v }))
              }
            />
            <ScrubNumberInput
              label="Y"
              value={shape.y}
              onChange={(v) =>
                dispatch(createUpdateShapeGeometryCommand(shape.id, { y: v }))
              }
            />
            <ScrubNumberInput
              label="W"
              value={shape.w}
              min={12}
              onChange={(v) =>
                dispatch(createUpdateShapeGeometryCommand(shape.id, { w: v }))
              }
            />
            <ScrubNumberInput
              label="H"
              value={shape.h}
              min={12}
              onChange={(v) =>
                dispatch(createUpdateShapeGeometryCommand(shape.id, { h: v }))
              }
            />
            <ScrubNumberInput
              label={`${t('inspector.rotation')} (°)`}
              value={shape.rotation}
              onChange={(v) =>
                dispatch(createUpdateShapeGeometryCommand(shape.id, { rotation: v }))
              }
            />
            <div className="space-y-1">
              <span className="block text-muted">Flip</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() =>
                    dispatch(
                      createUpdateShapeMetadataCommand(shape.id, {
                        flipX: !shape.flipX,
                      })
                    )
                  }
                  className={`flex h-7 flex-1 items-center justify-center rounded-control border border-border ${
                    shape.flipX ? 'bg-primary-soft text-primary' : ''
                  }`}
                  title="Flip Horizontal"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    dispatch(
                      createUpdateShapeMetadataCommand(shape.id, {
                        flipY: !shape.flipY,
                      })
                    )
                  }
                  className={`flex h-7 flex-1 items-center justify-center rounded-control border border-border ${
                    shape.flipY ? 'bg-primary-soft text-primary' : ''
                  }`}
                  title="Flip Vertical"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(shape.aspectLocked)}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeGeometryCommand(shape.id, {
                    aspectLocked: e.target.checked,
                  })
                )
              }
            />
            <span>{t('inspector.aspectLock')}</span>
          </label>

          {activePage && activePage.layers.length > 0 && (
            <label className="block space-y-1">
              <span className="text-muted">Layer</span>
              <select
                value={currentLayerId}
                onChange={(e) =>
                  dispatch(createMoveNodesToLayerCommand([shape.id], e.target.value))
                }
                className="h-7 w-full rounded-control border border-border bg-app px-2"
              >
                {activePage.layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Tabs.Content>

        {/* DATA TAB */}
        <Tabs.Content value="data" className="space-y-3 outline-none">
          <label className="block space-y-1">
            <span className="text-muted">Page Link (Drill-down)</span>
            <select
              value={shape.pageLinkId ?? ''}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeMetadataCommand(shape.id, {
                    pageLinkId: e.target.value || null,
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2"
            >
              <option value="">— Tidak ada —</option>
              {doc.pages.map((pg) => (
                <option key={pg.id} value={pg.id}>
                  {pg.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-muted">Hyperlink (URL)</span>
            <input
              type="url"
              value={shape.hyperlink ?? ''}
              placeholder="https://..."
              onChange={(e) =>
                dispatch(
                  createUpdateShapeMetadataCommand(shape.id, {
                    hyperlink: e.target.value,
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-muted">Tooltip</span>
            <input
              type="text"
              value={shape.tooltip ?? ''}
              onChange={(e) =>
                dispatch(
                  createUpdateShapeMetadataCommand(shape.id, {
                    tooltip: e.target.value,
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-muted">Alt Text (WCAG / SVG-PDF)</span>
            <input
              type="text"
              value={shape.altText ?? ''}
              placeholder="Deskripsi aksesibilitas shape"
              onChange={(e) =>
                dispatch(
                  createUpdateShapeMetadataCommand(shape.id, {
                    altText: e.target.value,
                  })
                )
              }
              className="h-7 w-full rounded-control border border-border bg-app px-2"
            />
          </label>

          {/* Custom Key-Value Metadata */}
          <div className="space-y-1.5 border-t border-border pt-2">
            <span className="font-semibold text-muted">Metadata Key-Value</span>
            {customEntries.map(([k, v]) => (
              <div key={k} className="flex items-center gap-1 font-mono text-[11px]">
                <span className="rounded bg-app px-1.5 py-0.5 text-muted">{k}</span>
                <span className="min-w-0 flex-1 truncate">{String(v)}</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextData = { ...(shape.data ?? {}) };
                    delete nextData[k];
                    dispatch(
                      createUpdateShapeMetadataCommand(shape.id, {
                        customData: nextData,
                      })
                    );
                  }}
                  className="rounded p-0.5 text-danger hover:bg-primary-soft"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={newMetaKey}
                onChange={(e) => setNewMetaKey(e.target.value)}
                placeholder="key"
                className="h-6 w-20 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
              />
              <input
                type="text"
                value={newMetaVal}
                onChange={(e) => setNewMetaVal(e.target.value)}
                placeholder="value"
                className="h-6 min-w-0 flex-1 rounded border border-border bg-app px-1.5 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newMetaKey.trim()) return;
                  dispatch(
                    createUpdateShapeMetadataCommand(shape.id, {
                      customData: {
                        ...(shape.data ?? {}),
                        [newMetaKey.trim()]: newMetaVal,
                      },
                    })
                  );
                  setNewMetaKey('');
                  setNewMetaVal('');
                }}
                className="flex h-6 w-6 items-center justify-center rounded bg-primary-soft text-primary"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
};
