import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, ChevronDown, ChevronRight, Search, Star } from 'lucide-react';
import {
  CONTAINER_DEFINITIONS,
  getDiagramModeConfig,
  getShapeDefinition,
  searchShapes,
  type ShapeCategory,
  type ShapeDefinition,
} from '@/engine/shapes/shapeRegistry';
import type { ContainerNode, DiagramMode } from '@/core/model/types';
import { useEditorStore } from '@/core/store/useEditorStore';

export interface ShapeLibraryPanelProps {
  diagramMode?: DiagramMode;
  onInsertAtCenter: (shapeType: string) => void;
  onInsertContainerAtCenter: (containerType: ContainerNode['containerType']) => void;
  onOpenCustomShapeEditor?: () => void;
  refreshKey?: number;
}

const CATEGORY_LABELS: Record<ShapeCategory, string> = {
  general: 'library.general',
  flowchart: 'library.flowchart',
  uml: 'library.uml',
  erd: 'library.erd',
  network: 'library.network',
  bpmn: 'library.bpmn',
  'c4-cloud': 'library.c4Cloud',
  wireframe: 'library.wireframe',
};

const ShapeThumb: React.FC<{ def: ShapeDefinition }> = ({ def }) => {
  const ir = useMemo(() => def.buildIR(40, 26, Math.min(def.defaultStyle.cornerRadius ?? 0, 8)), [def]);
  const fill =
    def.defaultStyle.fillType === 'none' || def.defaultStyle.fill === 'transparent'
      ? 'none'
      : (def.defaultStyle.fill ?? '#EEF0FF');
  const stroke =
    def.defaultStyle.stroke === 'transparent'
      ? '#64748B'
      : (def.defaultStyle.stroke ?? '#4F46E5');

  return (
    <svg viewBox="-24 -16 48 32" className="h-7 w-11 shrink-0 overflow-visible">
      <path
        d={ir.outline}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.5}
        strokeDasharray={def.type === 'textbox' ? '2 2' : undefined}
      />
      {ir.details?.map((d, idx) => (
        <path key={idx} d={d} fill="none" stroke={stroke} strokeWidth={1.2} />
      ))}
    </svg>
  );
};

export const ShapeLibraryPanel: React.FC<ShapeLibraryPanelProps> = ({
  diagramMode,
  onInsertAtCenter,
  onInsertContainerAtCenter,
  onOpenCustomShapeEditor,
  refreshKey = 0,
}) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'id';

  const activeTool = useEditorStore((s) => s.activeTool);
  const placingShapeType = useEditorStore((s) => s.placingShapeType);
  const favoriteShapes = useEditorStore((s) => s.favoriteShapes);
  const startPlacingShape = useEditorStore((s) => s.startPlacingShape);
  const toggleFavoriteShape = useEditorStore((s) => s.toggleFavoriteShape);

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const orderedCategories = useMemo(
    () => getDiagramModeConfig(diagramMode).priorityCategories,
    [diagramMode]
  );
  const filtered = useMemo(() => {
    void refreshKey;
    return searchShapes(query, lang);
  }, [query, lang, refreshKey]);
  const favoriteDefs = useMemo(
    () => favoriteShapes.map((type) => getShapeDefinition(type)),
    [favoriteShapes]
  );

  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const renderCard = (def: ShapeDefinition) => {
    const isPlacing = activeTool === 'place' && placingShapeType === def.type;
    const isFav = favoriteShapes.includes(def.type);
    const label = lang === 'id' ? def.labelId : def.labelEn;

    return (
      <div
        key={def.type}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-flowforge-shape', def.type);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => startPlacingShape(def.type)}
        onDoubleClick={() => onInsertAtCenter(def.type)}
        title={`${label} — Drag, Click, or Double-click`}
        className={`group relative flex cursor-grab flex-col items-center gap-1 rounded-control border p-1.5 text-center transition-colors active:cursor-grabbing ${
          isPlacing
            ? 'border-primary bg-primary-soft text-primary'
            : 'border-border hover:border-primary/60 hover:bg-primary-soft/50'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFavoriteShape(def.type);
          }}
          className={`absolute right-1 top-1 rounded p-0.5 ${
            isFav ? 'text-warning opacity-100' : 'text-muted opacity-0 group-hover:opacity-100'
          }`}
          title="Favorite"
        >
          <Star className={`h-2.5 w-2.5 ${isFav ? 'fill-current' : ''}`} />
        </button>
        <ShapeThumb def={def} />
        <span className="w-full truncate text-[11px] leading-tight">{label}</span>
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
              <div className="grid grid-cols-2 gap-1.5">
                {favoriteDefs.map(renderCard)}
              </div>
            )}
          </div>
        )}

        {/* Categories ordered by active Diagram Mode */}
        {orderedCategories.map((catId) => {
          const items = filtered.filter((d) => d.category === catId);
          if (items.length === 0) return null;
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
                {t(CATEGORY_LABELS[catId])} ({items.length})
              </button>
              {!isCollapsed && (
                <div className="grid grid-cols-2 gap-1.5">
                  {items.map(renderCard)}
                </div>
              )}
            </div>
          );
        })}

        {/* Containers (Package, Boundary, Sequence Fragment, Subnet, Frame) */}
        {!query.trim() && (
          <div>
            <button
              type="button"
              onClick={() => toggleSection('containers')}
              className="mb-1.5 flex w-full items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
            >
              {collapsed.containers ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              {t('library.containers')} ({CONTAINER_DEFINITIONS.length})
            </button>
            {!collapsed.containers && (
              <div className="grid grid-cols-2 gap-1.5">
                {CONTAINER_DEFINITIONS.map((c) => {
                  const label = lang === 'id' ? c.labelId : c.labelEn;
                  return (
                    <div
                      key={c.containerType}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/x-flowforge-container',
                          c.containerType
                        );
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onDoubleClick={() => onInsertContainerAtCenter(c.containerType)}
                      title={`${label} — Drag or Double-click`}
                      className="flex cursor-grab flex-col items-center gap-1 rounded-control border border-dashed border-border p-1.5 text-center hover:border-primary/60 hover:bg-primary-soft/50 active:cursor-grabbing"
                    >
                      <Box className="h-5 w-5 text-primary/80" />
                      <span className="w-full truncate text-[11px] leading-tight">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
