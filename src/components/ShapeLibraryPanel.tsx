import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, ChevronDown, ChevronRight, Pencil, Search, Star, Trash2 } from 'lucide-react';
import {
  CONTAINER_DEFINITIONS,
  getDiagramModeConfig,
  getShapeDefinition,
  searchShapes,
  type ContainerDefinition,
  type ShapeCategory,
  type ShapeDefinition,
} from '@/engine/shapes/shapeRegistry';
import type { CustomShapeRecord, DiagramMode } from '@/core/model/types';
import {
  useEditorStore,
  type LibraryDragState,
  type StandaloneLinePreset,
} from '@/core/store/useEditorStore';

export interface ShapeLibraryPanelProps {
  diagramMode?: DiagramMode;
  onInsertAtCenter: (shapeType: string) => void;
  onInsertContainerAtCenter: (containerPreset: string) => void;
  onInsertLineAtCenter?: (preset: StandaloneLinePreset) => void;
  onOpenCustomShapeEditor?: () => void;
  onEditCustomShape?: (
    record: CustomShapeRecord,
    scope: 'project' | 'app' | 'both'
  ) => void;
  onDeleteCustomShape?: (
    shapeId: string,
    scope: 'project' | 'app' | 'both'
  ) => void;
  refreshKey?: number;
}

const STANDALONE_LINE_ITEMS: Array<{
  preset: StandaloneLinePreset;
  labelId: string;
  labelEn: string;
}> = [
  { preset: 'solid', labelId: 'Garis Lurus', labelEn: 'Straight Line' },
  { preset: 'arrow', labelId: 'Garis Panah', labelEn: 'Arrow Line' },
  { preset: 'dashed', labelId: 'Garis Putus', labelEn: 'Dashed Line' },
];

const CATEGORY_LABELS: Record<ShapeCategory, string> = {
  general: 'library.general',
  flowchart: 'library.flowchart',
  activity: 'library.activity',
  uml: 'library.uml',
  erd: 'library.erd',
  network: 'library.network',
  bpmn: 'library.bpmn',
  'c4-cloud': 'library.c4Cloud',
  wireframe: 'library.wireframe',
};

const ContainerThumb: React.FC<{ def: ContainerDefinition }> = ({ def }) => {
  const stroke = def.defaultStyle.stroke ?? '#4F46E5';
  if (def.presetId === 'swimlane-horizontal') {
    return (
      <svg viewBox="0 0 44 28" className="pointer-events-none h-7 w-11 shrink-0 select-none">
        <rect x="2" y="2" width="40" height="24" rx="2" fill="#FFFFFF" stroke={stroke} strokeWidth="1.4" />
        <rect x="2" y="2" width="9" height="24" fill={`${stroke}1F`} stroke={stroke} strokeWidth="1" />
        <line x1="2" y1="10" x2="42" y2="10" stroke={stroke} strokeWidth="1" />
        <line x1="2" y1="18" x2="42" y2="18" stroke={stroke} strokeWidth="1" />
      </svg>
    );
  }
  if (def.presetId === 'swimlane-vertical') {
    return (
      <svg viewBox="0 0 44 28" className="pointer-events-none h-7 w-11 shrink-0 select-none">
        <rect x="2" y="2" width="40" height="24" rx="2" fill="#FFFFFF" stroke={stroke} strokeWidth="1.4" />
        <rect x="2" y="2" width="40" height="7" fill={`${stroke}1F`} stroke={stroke} strokeWidth="1" />
        <line x1="15.3" y1="2" x2="15.3" y2="26" stroke={stroke} strokeWidth="1" />
        <line x1="28.6" y1="2" x2="28.6" y2="26" stroke={stroke} strokeWidth="1" />
      </svg>
    );
  }
  if (def.presetId === 'uml-boundary') {
    return (
      <svg viewBox="0 0 44 28" className="pointer-events-none h-7 w-11 shrink-0 select-none">
        <rect x="4" y="2" width="36" height="24" rx="3" fill={`${stroke}12`} stroke={stroke} strokeWidth="1.4" />
        <line x1="4" y1="9" x2="40" y2="9" stroke={stroke} strokeWidth="1" />
        <ellipse cx="22" cy="17.5" rx="9" ry="4" fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="2 1.5" />
      </svg>
    );
  }
  return <Box className="pointer-events-none h-5 w-5 text-primary/80" />;
};

const ShapeThumb: React.FC<{ def: ShapeDefinition }> = ({ def }) => {
  const { ir, viewBox } = useMemo(() => {
    const w = Math.max(40, Math.min(def.defaultW, 120));
    const h = Math.max(26, Math.min(def.defaultH, 96));
    const padX = Math.max(8, Math.round(w * 0.14));
    const padY = Math.max(6, Math.round(h * 0.14));
    return {
      ir: def.buildIR(w, h, Math.min(def.defaultStyle.cornerRadius ?? 0, 14)),
      viewBox: `${-w / 2 - padX} ${-h / 2 - padY} ${w + padX * 2} ${h + padY * 2}`,
    };
  }, [def]);
  const fill =
    def.defaultStyle.fillType === 'none' || def.defaultStyle.fill === 'transparent'
      ? 'none'
      : (def.defaultStyle.fill ?? '#EEF0FF');
  const stroke =
    def.defaultStyle.stroke === 'transparent'
      ? '#64748B'
      : (def.defaultStyle.stroke ?? '#4F46E5');

  return (
    <svg viewBox={viewBox} className="pointer-events-none h-7 w-11 shrink-0 overflow-hidden select-none">
      {ir.subLayers && ir.subLayers.length > 0 ? (
        ir.subLayers.map((sl, idx) => {
          const slFill =
            sl.fill === 'none' || !sl.closed
              ? 'none'
              : sl.fill && sl.fill !== 'inherit'
                ? sl.fill
                : fill;
          const slStroke =
            sl.stroke === 'none'
              ? 'none'
              : sl.stroke && sl.stroke !== 'inherit'
                ? sl.stroke
                : stroke;
          const dashArr =
            sl.strokeDash === 'dashed'
              ? '4 3'
              : sl.strokeDash === 'dotted'
                ? '1.5 2.5'
                : undefined;
          return (
            <path
              key={idx}
              d={sl.d}
              fill={slFill}
              stroke={slStroke}
              strokeWidth={sl.strokeWidth ?? 1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={dashArr}
              vectorEffect="non-scaling-stroke"
            />
          );
        })
      ) : (
        <>
          <path
            d={ir.outline}
            fill={fill}
            stroke={stroke}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={def.type === 'textbox' ? '2 2' : undefined}
          />
          {ir.details?.map((d, idx) => (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={1.25}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      )}
    </svg>
  );
};

export const ShapeLibraryPanel: React.FC<ShapeLibraryPanelProps> = ({
  diagramMode,
  onInsertAtCenter,
  onInsertContainerAtCenter,
  onInsertLineAtCenter,
  onOpenCustomShapeEditor,
  onEditCustomShape,
  onDeleteCustomShape,
  refreshKey = 0,
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'id';

  const activeTool = useEditorStore((s) => s.activeTool);
  const placingShapeType = useEditorStore((s) => s.placingShapeType);
  const placingContainerType = useEditorStore((s) => s.placingContainerType);
  const placingLinePreset = useEditorStore((s) => s.placingLinePreset);
  const libraryDrag = useEditorStore((s) => s.libraryDrag);
  const viewportZoom = useEditorStore((s) => s.viewport.zoom);
  const favoriteShapes = useEditorStore((s) => s.favoriteShapes);
  const startPlacingShape = useEditorStore((s) => s.startPlacingShape);
  const startPlacingContainer = useEditorStore((s) => s.startPlacingContainer);
  const startPlacingLine = useEditorStore((s) => s.startPlacingLine);
  const setLibraryDrag = useEditorStore((s) => s.setLibraryDrag);
  const toggleFavoriteShape = useEditorStore((s) => s.toggleFavoriteShape);

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const didPointerDragRef = useRef(false);

  /**
   * Cross-OS pointer-based drag initiation (immune to Windows Tauri 2 WebView2 OLE DnD quirks).
   */
  const startPointerDrag = (
    kind: LibraryDragState['kind'],
    itemType: string,
    label: string,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        dragging = true;
        didPointerDragRef.current = true;
      }
      setLibraryDrag({
        kind,
        itemType,
        label,
        clientX: ev.clientX,
        clientY: ev.clientY,
      });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (dragging) {
        window.setTimeout(() => {
          didPointerDragRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const orderedCategories = useMemo(
    () => getDiagramModeConfig(diagramMode).priorityCategories,
    [diagramMode]
  );
  const filtered = useMemo(() => {
    void refreshKey;
    return searchShapes(query, lang);
  }, [query, lang, refreshKey]);
  const customDefs = useMemo(
    () => filtered.filter((d) => d.isCustom),
    [filtered, refreshKey]
  );
  const builtinFiltered = useMemo(
    () => filtered.filter((d) => !d.isCustom),
    [filtered, refreshKey]
  );
  const favoriteDefs = useMemo(
    () => favoriteShapes.map((type) => getShapeDefinition(type)),
    [favoriteShapes, refreshKey]
  );

  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const renderCard = (def: ShapeDefinition) => {
    const isPlacing = activeTool === 'place' && placingShapeType === def.type;
    const isFav = favoriteShapes.includes(def.type);
    const label = lang === 'id' ? def.labelId : def.labelEn;
    const scopeLabel =
      def.customScope === 'both'
        ? 'Proj+App'
        : def.customScope === 'app'
          ? 'App'
          : def.customScope === 'project'
            ? 'Project'
            : null;

    return (
      <div
        key={def.type}
        onPointerDown={(e) => startPointerDrag('shape', def.type, label, e)}
        onClick={() => {
          if (didPointerDragRef.current) return;
          startPlacingShape(def.type);
        }}
        onDoubleClick={() => onInsertAtCenter(def.type)}
        title={`${label} — Drag, Click, or Double-click`}
        className={`group relative flex select-none cursor-grab flex-col items-center gap-1 rounded-control border p-1.5 text-center transition-all active:scale-[0.98] active:cursor-grabbing ${
          isPlacing
            ? 'border-primary bg-primary-soft text-primary shadow-sm'
            : 'border-border hover:border-primary/70 hover:bg-primary-soft/50 hover:shadow-sm'
        }`}
      >
        {def.isCustom && (
          <div className="pointer-events-none absolute left-1 top-1 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
            {def.customRecord && onEditCustomShape && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditCustomShape(def.customRecord!, def.customScope ?? 'project');
                }}
                className="cursor-pointer rounded bg-panel/90 p-0.5 text-muted hover:text-primary"
                title="Edit Shape Kustom"
                aria-label={`Edit ${label}`}
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
            )}
            {onDeleteCustomShape && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteCustomShape(def.type, def.customScope ?? 'project');
                }}
                className="cursor-pointer rounded bg-panel/90 p-0.5 text-muted hover:text-danger"
                title="Hapus Shape Kustom"
                aria-label={`Delete ${label}`}
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFavoriteShape(def.type);
          }}
          className={`absolute right-1 top-1 z-10 cursor-pointer rounded p-0.5 transition-opacity ${
            isFav
              ? 'pointer-events-auto text-warning opacity-100'
              : 'pointer-events-none text-muted opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'
          }`}
          title="Favorite"
        >
          <Star className={`h-2.5 w-2.5 ${isFav ? 'fill-current' : ''}`} />
        </button>
        <ShapeThumb def={def} />
        <span className="pointer-events-none w-full truncate text-[11px] leading-tight">
          {label}
        </span>
        {scopeLabel && (
          <span className="pointer-events-none rounded bg-primary-soft px-1 text-[9px] font-medium text-primary">
            {scopeLabel}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative mb-2 flex gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('library.searchPlaceholder')}
            className="h-7 w-full rounded-control border border-border bg-app pl-7 pr-2 text-xs focus:border-primary focus:outline-none"
          />
        </div>
        {onOpenCustomShapeEditor && (
          <button
            type="button"
            onClick={onOpenCustomShapeEditor}
            title="Buat Shape Kustom"
            className="flex h-7 shrink-0 items-center rounded-control border border-border px-2 text-xs font-medium hover:border-primary hover:bg-primary-soft"
          >
            +
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {/* Favorites */}
        {!query.trim() && favoriteDefs.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => toggleSection('favorites')}
              className="mb-1.5 flex w-full items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
            >
              {collapsed.favorites ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              {t('library.favorites')} ({favoriteDefs.length})
            </button>
            {!collapsed.favorites && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-1.5">
                {favoriteDefs.map(renderCard)}
              </div>
            )}
          </div>
        )}

        {/* Custom Shapes (Project / Global App) */}
        {(customDefs.length > 0 || !query.trim()) && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <button
                type="button"
                onClick={() => toggleSection('custom')}
                className="flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
              >
                {collapsed.custom ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                Custom ({customDefs.length})
              </button>
              {onOpenCustomShapeEditor && (
                <button
                  type="button"
                  onClick={onOpenCustomShapeEditor}
                  className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary-soft"
                >
                  + Baru
                </button>
              )}
            </div>
            {!collapsed.custom &&
              (customDefs.length > 0 ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-1.5">
                  {customDefs.map(renderCard)}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCustomShapeEditor}
                  className="w-full truncate rounded-control border border-dashed border-border px-2 py-2 text-[11px] text-muted hover:border-primary hover:text-primary"
                >
                  + Buat Custom
                </button>
              ))}
          </div>
        )}

        {/* Standalone Lines (Phase 17: Insert Line) */}
        {(!query.trim() ||
          STANDALONE_LINE_ITEMS.some((li) =>
            `${li.labelId} ${li.labelEn} line garis`.toLowerCase().includes(query.trim().toLowerCase())
          )) && (
          <div>
            <button
              type="button"
              onClick={() => toggleSection('lines')}
              className="mb-1.5 flex w-full items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
            >
              {collapsed.lines ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              {lang === 'id' ? 'Garis' : 'Lines'} ({STANDALONE_LINE_ITEMS.length})
            </button>
            {!collapsed.lines && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-1.5">
                {STANDALONE_LINE_ITEMS.map((item) => {
                  const label = lang === 'id' ? item.labelId : item.labelEn;
                  const isPlacingLine =
                    activeTool === 'place' && placingLinePreset === item.preset;
                  return (
                    <div
                      key={item.preset}
                      onPointerDown={(e) => startPointerDrag('line', item.preset, label, e)}
                      onClick={() => {
                        if (didPointerDragRef.current) return;
                        startPlacingLine(item.preset);
                      }}
                      onDoubleClick={() => onInsertLineAtCenter?.(item.preset)}
                      title={`${label} — Drag, Click, or Double-click`}
                      className={`flex select-none cursor-grab flex-col items-center gap-1 rounded-control border p-1.5 text-center transition-all active:scale-[0.98] active:cursor-grabbing ${
                        isPlacingLine
                          ? 'border-primary bg-primary-soft text-primary shadow-sm'
                          : 'border-border hover:border-primary/70 hover:bg-primary-soft/50 hover:shadow-sm'
                      }`}
                    >
                      <svg
                        viewBox="0 0 44 24"
                        className="pointer-events-none h-7 w-11 shrink-0 select-none"
                      >
                        <line
                          x1="4"
                          y1="12"
                          x2={item.preset === 'arrow' ? '34' : '40'}
                          y2="12"
                          stroke="#4F46E5"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeDasharray={item.preset === 'dashed' ? '5 3' : undefined}
                        />
                        {item.preset === 'arrow' && (
                          <path d="M 40 12 L 32 7.5 L 34 12 L 32 16.5 Z" fill="#4F46E5" />
                        )}
                      </svg>
                      <span className="pointer-events-none w-full truncate text-[11px] leading-tight">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Categories ordered by active Diagram Mode (including domain-matched containers like Use Case Boundary & Activity Swimlanes) */}
        {orderedCategories.map((catId) => {
          const items = builtinFiltered.filter((d) => d.category === catId);
          const q = query.trim().toLowerCase();
          const catContainers = CONTAINER_DEFINITIONS.filter((c) => {
            if (!c.categories?.includes(catId)) return false;
            if (!q) return true;
            return `${c.presetId} ${c.containerType} ${c.labelId} ${c.labelEn} ${c.searchKeywords ?? ''}`
              .toLowerCase()
              .includes(q);
          });
          const totalCount = items.length + catContainers.length;
          if (totalCount === 0) return null;
          const isCollapsed = Boolean(collapsed[catId]) && !query.trim();
          return (
            <div key={catId}>
              <button
                type="button"
                onClick={() => toggleSection(catId)}
                className="mb-1.5 flex w-full items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                {t(CATEGORY_LABELS[catId])} ({totalCount})
              </button>
              {!isCollapsed && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-1.5">
                  {items.map(renderCard)}
                  {catContainers.map((c) => {
                    const label = lang === 'id' ? c.labelId : c.labelEn;
                    const isPlacingCont =
                      activeTool === 'place' && placingContainerType === c.presetId;
                    return (
                      <div
                        key={c.presetId}
                        onPointerDown={(e) =>
                          startPointerDrag('container', c.presetId, label, e)
                        }
                        onClick={() => {
                          if (didPointerDragRef.current) return;
                          startPlacingContainer(c.presetId);
                        }}
                        onDoubleClick={() => onInsertContainerAtCenter(c.presetId)}
                        title={`${label} — Drag, Click, or Double-click`}
                        className={`flex select-none cursor-grab flex-col items-center gap-1 rounded-control border border-dashed p-1.5 text-center transition-all active:scale-[0.98] active:cursor-grabbing ${
                          isPlacingCont
                            ? 'border-primary bg-primary-soft text-primary shadow-sm'
                            : 'border-border hover:border-primary/70 hover:bg-primary-soft/50 hover:shadow-sm'
                        }`}
                      >
                        <ContainerThumb def={c} />
                        <span className="pointer-events-none w-full truncate text-[11px] leading-tight">
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* General Containers (Package, Sequence Fragment, Subnet, Frame) — searchable */}
        {(() => {
          const q = query.trim().toLowerCase();
          const generalContainers = CONTAINER_DEFINITIONS.filter((c) => {
            if (c.categories && c.categories.length > 0) return false;
            if (!q) return true;
            return `${c.presetId} ${c.containerType} ${c.labelId} ${c.labelEn} ${c.searchKeywords ?? ''}`
              .toLowerCase()
              .includes(q);
          });
          if (generalContainers.length === 0) return null;
          const isCollapsed = Boolean(collapsed.containers) && !q;
          return (
            <div>
              <button
                type="button"
                onClick={() => toggleSection('containers')}
                className="mb-1.5 flex w-full items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                {t('library.containers')} ({generalContainers.length})
              </button>
              {!isCollapsed && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-1.5">
                  {generalContainers.map((c) => {
                    const label = lang === 'id' ? c.labelId : c.labelEn;
                    const isPlacingCont =
                      activeTool === 'place' && placingContainerType === c.presetId;
                    return (
                      <div
                        key={c.presetId}
                        onPointerDown={(e) =>
                          startPointerDrag('container', c.presetId, label, e)
                        }
                        onClick={() => {
                          if (didPointerDragRef.current) return;
                          startPlacingContainer(c.presetId);
                        }}
                        onDoubleClick={() => onInsertContainerAtCenter(c.presetId)}
                        title={`${label} — Drag, Click, or Double-click`}
                        className={`flex select-none cursor-grab flex-col items-center gap-1 rounded-control border border-dashed p-1.5 text-center transition-all active:scale-[0.98] active:cursor-grabbing ${
                          isPlacingCont
                            ? 'border-primary bg-primary-soft text-primary shadow-sm'
                            : 'border-border hover:border-primary/70 hover:bg-primary-soft/50 hover:shadow-sm'
                        }`}
                      >
                        <ContainerThumb def={c} />
                        <span className="pointer-events-none w-full truncate text-[11px] leading-tight">
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Cross-OS Floating Live Shape Preview (clean, zero heavy shadow halo) */}
      {libraryDrag &&
        (() => {
          const z = Math.max(0.35, Math.min(1.5, viewportZoom));
          if (libraryDrag.kind === 'shape') {
            const def = getShapeDefinition(libraryDrag.itemType);
            const w = Math.max(48, Math.min(260, def.defaultW * z));
            const h = Math.max(34, Math.min(200, def.defaultH * z));
            const ir = def.buildIR(
              def.defaultW,
              def.defaultH,
              def.defaultStyle.cornerRadius ?? 0
            );
            const fill =
              def.defaultStyle.fillType === 'none' || def.defaultStyle.fill === 'transparent'
                ? 'none'
                : (def.defaultStyle.fill ?? '#EEF0FF');
            const stroke =
              def.defaultStyle.stroke === 'transparent'
                ? '#64748B'
                : (def.defaultStyle.stroke ?? '#4F46E5');
            const pad = 6;
            const vb = `${-def.defaultW / 2 - pad} ${-def.defaultH / 2 - pad} ${def.defaultW + pad * 2} ${def.defaultH + pad * 2}`;
            return (
              <div
                style={{
                  left: libraryDrag.clientX - w / 2,
                  top: libraryDrag.clientY - h / 2,
                  width: w,
                  height: h,
                }}
                className="pointer-events-none fixed z-50 select-none opacity-85"
              >
                <svg viewBox={vb} className="h-full w-full overflow-visible">
                  {ir.subLayers && ir.subLayers.length > 0 ? (
                    ir.subLayers.map((sl, idx) => (
                      <path
                        key={idx}
                        d={sl.d}
                        fill={
                          sl.fill === 'none' || !sl.closed
                            ? 'none'
                            : sl.fill && sl.fill !== 'inherit'
                              ? sl.fill
                              : fill
                        }
                        stroke={
                          sl.stroke === 'none'
                            ? 'none'
                            : sl.stroke && sl.stroke !== 'inherit'
                              ? sl.stroke
                              : stroke
                        }
                        strokeWidth={sl.strokeWidth ?? 1.5}
                        strokeDasharray={
                          sl.strokeDash === 'dashed'
                            ? '6 4'
                            : sl.strokeDash === 'dotted'
                              ? '2 3'
                              : undefined
                        }
                      />
                    ))
                  ) : (
                    <>
                      <path
                        d={ir.outline}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={1.5}
                        strokeDasharray={def.type === 'textbox' ? '4 3' : undefined}
                      />
                      {ir.details?.map((d, idx) => (
                        <path key={idx} d={d} fill="none" stroke={stroke} strokeWidth={1.3} />
                      ))}
                    </>
                  )}
                </svg>
              </div>
            );
          }

          if (libraryDrag.kind === 'line') {
            const w = Math.max(80, Math.min(220, 160 * z));
            const h = 24;
            const preset = libraryDrag.itemType;
            return (
              <div
                style={{
                  left: libraryDrag.clientX - w / 2,
                  top: libraryDrag.clientY - h / 2,
                  width: w,
                  height: h,
                }}
                className="pointer-events-none fixed z-50 select-none opacity-85"
              >
                <svg viewBox={`0 0 ${w} ${h}`} className="h-full w-full overflow-visible">
                  <line
                    x1={2}
                    y1={h / 2}
                    x2={preset === 'arrow' ? w - 8 : w - 2}
                    y2={h / 2}
                    stroke="#334155"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeDasharray={preset === 'dashed' ? '6 4' : undefined}
                  />
                  {preset === 'arrow' && (
                    <path
                      d={`M ${w - 2} ${h / 2} L ${w - 11} ${h / 2 - 4.5} L ${w - 9} ${h / 2} L ${w - 11} ${h / 2 + 4.5} Z`}
                      fill="#334155"
                    />
                  )}
                </svg>
              </div>
            );
          }

          // Container preview
          const cw = Math.max(120, Math.min(240, 200 * z));
          const ch = Math.max(80, Math.min(160, 130 * z));
          return (
            <div
              style={{
                left: libraryDrag.clientX - cw / 2,
                top: libraryDrag.clientY - ch / 2,
                width: cw,
                height: ch,
              }}
              className="pointer-events-none fixed z-50 flex items-start rounded-control border border-dashed border-primary/80 bg-primary-soft/30 px-2 py-1 text-[11px] font-medium text-primary opacity-85"
            >
              {libraryDrag.label}
            </div>
          );
        })()}
    </div>
  );
};
