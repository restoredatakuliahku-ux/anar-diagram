import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { FlowForgeDocument, Page } from '@/core/model/types';
import {
  createAddLayerCommand,
  createAddPageCommand,
  createDeleteLayerCommand,
  createDeletePageCommand,
  createDuplicatePageCommand,
  createReorderLayerCommand,
  createReorderPageCommand,
  createRenamePageCommand,
  createSwitchPageCommand,
  createUpdateLayerCommand,
} from '@/core/commands/pageLayerCommands';
import { createToggleLayerFlagCommand } from '@/core/commands/nodeCommands';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { useEditorStore } from '@/core/store/useEditorStore';

const LAYER_COLORS = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#F43F5E', '#8B5CF6'];

export const LayersManagerPanel: React.FC<{ activePage: Page | undefined }> = ({
  activePage,
}) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  if (!activePage) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 text-xs">
      <button
        type="button"
        onClick={() =>
          dispatch(
            createAddLayerCommand(
              `layer-${Date.now().toString(36)}`,
              `Layer ${activePage.layers.length + 1}`,
              LAYER_COLORS[activePage.layers.length % LAYER_COLORS.length]
            )
          )
        }
        className="flex h-7 items-center justify-center gap-1 rounded-control border border-dashed border-border hover:border-primary hover:bg-primary-soft"
      >
        <Plus className="h-3.5 w-3.5" />
        Tambah Layer
      </button>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {activePage.layers.map((layer, idx) => (
          <div
            key={layer.id}
            className="flex items-center gap-1.5 rounded-control border border-border px-2 py-1.5"
          >
            <span
              style={{ backgroundColor: layer.color ?? '#4F46E5' }}
              className="h-2.5 w-2.5 shrink-0 rounded-full"
            />
            <input
              type="text"
              value={layer.name}
              onChange={(e) =>
                dispatch(createUpdateLayerCommand(layer.id, { name: e.target.value }))
              }
              className="min-w-0 flex-1 bg-transparent font-medium outline-none focus:underline"
            />
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => dispatch(createReorderLayerCommand(layer.id, idx - 1))}
              className="rounded p-0.5 hover:bg-primary-soft disabled:opacity-30"
              title="Naikkan layer"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={idx === activePage.layers.length - 1}
              onClick={() => dispatch(createReorderLayerCommand(layer.id, idx + 1))}
              className="rounded p-0.5 hover:bg-primary-soft disabled:opacity-30"
              title="Turunkan layer"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch(createToggleLayerFlagCommand(layer.id, 'visible'))
              }
              className="rounded p-0.5 hover:bg-primary-soft"
              title="Tampil/Sembunyi"
            >
              {layer.visible ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 text-muted" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch(createToggleLayerFlagCommand(layer.id, 'locked'))
              }
              className="rounded p-0.5 hover:bg-primary-soft"
              title="Kunci layer"
            >
              {layer.locked ? (
                <Lock className="h-3.5 w-3.5 text-warning" />
              ) : (
                <Unlock className="h-3.5 w-3.5 text-muted" />
              )}
            </button>
            {activePage.layers.length > 1 && (
              <button
                type="button"
                onClick={() => dispatch(createDeleteLayerCommand(layer.id))}
                className="rounded p-0.5 text-danger hover:bg-primary-soft"
                title="Hapus layer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export const PagesManagerPanel: React.FC<{ doc: FlowForgeDocument }> = ({ doc }) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const clearSelection = useEditorStore((s) => s.clearSelection);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 text-xs">
      <button
        type="button"
        onClick={() => {
          dispatch(createAddPageCommand(`page-${Date.now().toString(36)}`));
          clearSelection();
        }}
        className="flex h-7 items-center justify-center gap-1 rounded-control border border-dashed border-border hover:border-primary hover:bg-primary-soft"
      >
        <Plus className="h-3.5 w-3.5" />
        Tambah Halaman
      </button>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {doc.pages.map((pg, idx) => {
          const isActive = pg.id === (doc.activePageId ?? doc.pages[0]?.id);
          return (
            <div
              key={pg.id}
              onClick={() => {
                if (!isActive) {
                  dispatch(createSwitchPageCommand(pg.id));
                  clearSelection();
                }
              }}
              className={`flex cursor-pointer items-center gap-1 rounded-control border px-2 py-1.5 ${
                isActive
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border hover:bg-primary-soft/40'
              }`}
            >
              <input
                type="text"
                value={pg.name}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  dispatch(createRenamePageCommand(pg.id, e.target.value))
                }
                className="min-w-0 flex-1 bg-transparent font-medium outline-none focus:underline"
              />
              <button
                type="button"
                disabled={idx === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  dispatch(createReorderPageCommand(pg.id, idx - 1));
                }}
                className="rounded p-0.5 hover:bg-panel disabled:opacity-30"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={idx === doc.pages.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  dispatch(createReorderPageCommand(pg.id, idx + 1));
                }}
                className="rounded p-0.5 hover:bg-panel disabled:opacity-30"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dispatch(
                    createDuplicatePageCommand(pg.id, `page-${Date.now().toString(36)}`)
                  );
                }}
                className="rounded p-0.5 hover:bg-panel"
                title="Duplikat halaman"
              >
                <Copy className="h-3 w-3" />
              </button>
              {doc.pages.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    dispatch(createDeletePageCommand(pg.id));
                    clearSelection();
                  }}
                  className="rounded p-0.5 text-danger hover:bg-panel"
                  title="Hapus halaman"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
