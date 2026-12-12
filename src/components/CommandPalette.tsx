import React, { useEffect, useMemo, useState } from 'react';
import { Command, FileText, Search, Shapes, Sparkles } from 'lucide-react';

export interface PaletteItem {
  id: string;
  group: 'action' | 'shape' | 'page';
  label: string;
  shortcut?: string;
  keywords?: string;
  onSelect: () => void;
}

export function filterPaletteItems(
  items: PaletteItem[],
  query: string
): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, 18);
  return items
    .filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        (it.keywords?.toLowerCase().includes(q) ?? false) ||
        it.group.includes(q)
    )
    .slice(0, 20);
}

export const CommandPalette: React.FC<{
  open: boolean;
  items: PaletteItem[];
  onClose: () => void;
}> = ({ open, items, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const filtered = useMemo(() => filterPaletteItems(items, query), [items, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-20 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-dialog border border-border bg-panel shadow-dialog"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <Search className="h-4 w-4 text-muted" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIdx]) {
                e.preventDefault();
                filtered[activeIdx].onSelect();
                onClose();
              }
            }}
            placeholder="Cari aksi, shape, atau halaman... (Esc untuk tutup)"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <span className="flex items-center gap-0.5 rounded bg-app px-1.5 py-0.5 font-mono text-[10px] text-muted">
            <Command className="h-2.5 w-2.5" />K
          </span>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              Tidak ditemukan hasil untuk &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-control px-2.5 py-2 text-left text-xs ${
                  idx === activeIdx
                    ? 'bg-primary-soft text-primary'
                    : 'hover:bg-primary-soft/50'
                }`}
              >
                <span className="flex items-center gap-2">
                  {item.group === 'shape' ? (
                    <Shapes className="h-3.5 w-3.5 text-accent" />
                  ) : item.group === 'page' ? (
                    <FileText className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                  )}
                  <span className="font-medium">{item.label}</span>
                </span>
                {item.shortcut && (
                  <span className="rounded bg-app px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    {item.shortcut}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
