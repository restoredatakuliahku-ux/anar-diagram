import React, { useMemo, useState } from 'react';
import { Replace, Search, X } from 'lucide-react';
import type { FlowForgeDocument } from '@/core/model/types';
import {
  createReplaceAllTextCommand,
  createSwitchPageCommand,
  searchTextAcrossDocument,
} from '@/core/commands/pageLayerCommands';
import { useDocumentStore } from '@/core/store/useDocumentStore';
import { useEditorStore } from '@/core/store/useEditorStore';

export const FindReplaceModal: React.FC<{
  open: boolean;
  doc: FlowForgeDocument;
  onClose: () => void;
}> = ({ open, doc, onClose }) => {
  const dispatch = useDocumentStore((s) => s.dispatch);
  const selectOnly = useEditorStore((s) => s.selectOnly);
  const showToast = useEditorStore((s) => s.showToast);

  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);

  const matches = useMemo(
    () => searchTextAcrossDocument(doc, findText, caseSensitive),
    [doc, findText, caseSensitive]
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Find and Replace"
      className="fixed right-6 top-24 z-40 w-80 rounded-card border border-border bg-panel p-3 text-xs shadow-dialog"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 font-semibold">
          <Search className="h-3.5 w-3.5 text-primary" />
          Cari &amp; Ganti Lintas Halaman
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 hover:bg-primary-soft"
          aria-label="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2">
        <input
          autoFocus
          type="text"
          value={findText}
          onChange={(e) => setFindText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
          placeholder="Cari teks..."
          className="h-7 w-full rounded-control border border-border bg-app px-2"
        />
        <input
          type="text"
          value={replaceText}
          onChange={(e) => setReplaceText(e.target.value)}
          placeholder="Ganti dengan..."
          className="h-7 w-full rounded-control border border-border bg-app px-2"
        />

        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(e) => setCaseSensitive(e.target.checked)}
            />
            <span>Case sensitive</span>
          </label>
          <button
            type="button"
            disabled={!findText.trim() || matches.length === 0}
            onClick={() => {
              dispatch(
                createReplaceAllTextCommand(findText, replaceText, caseSensitive)
              );
              showToast(`Mengganti teks di ${matches.length} elemen`);
            }}
            className="flex h-7 items-center gap-1 rounded-control bg-primary px-2.5 font-medium text-white disabled:opacity-40"
          >
            <Replace className="h-3.5 w-3.5" />
            Ganti Semua ({matches.length})
          </button>
        </div>

        {matches.length > 0 && (
          <div className="max-h-40 space-y-1 overflow-y-auto border-t border-border pt-2">
            {matches.slice(0, 25).map((m) => (
              <button
                key={`${m.pageId}-${m.nodeId}`}
                type="button"
                onClick={() => {
                  if (doc.activePageId !== m.pageId) {
                    dispatch(createSwitchPageCommand(m.pageId));
                  }
                  selectOnly(m.nodeId);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-primary-soft"
              >
                <span className="truncate font-medium">{m.preview}</span>
                <span className="ml-2 shrink-0 text-[10px] text-muted">
                  {m.pageName}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
