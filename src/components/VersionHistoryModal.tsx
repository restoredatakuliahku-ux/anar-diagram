import React, { useEffect, useState } from 'react';
import { History, RotateCcw, Save, X } from 'lucide-react';
import type { FlowForgeDocument } from '@/core/model/types';
import {
  listVersionSnapshots,
  parseDocumentFromJson,
  saveVersionSnapshot,
  type VersionSnapshotEntry,
} from '@/engine/io/persistenceService';
import { useEditorStore } from '@/core/store/useEditorStore';

export const VersionHistoryModal: React.FC<{
  open: boolean;
  doc: FlowForgeDocument;
  onRestore: (doc: FlowForgeDocument) => void;
  onClose: () => void;
}> = ({ open, doc, onRestore, onClose }) => {
  const showToast = useEditorStore((s) => s.showToast);
  const [snapshots, setSnapshots] = useState<VersionSnapshotEntry[]>([]);
  const [label, setLabel] = useState('');

  useEffect(() => {
    if (!open) return;
    void listVersionSnapshots(doc.id).then(setSnapshots);
  }, [open, doc.id]);

  if (!open) return null;

  const handleSaveSnapshot = async () => {
    const name = label.trim() || `Snapshot ${snapshots.length + 1}`;
    await saveVersionSnapshot(doc, name);
    setLabel('');
    setSnapshots(await listVersionSnapshots(doc.id));
    showToast(`Snapshot "${name}" tersimpan`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Version Snapshots"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <History className="h-4 w-4 text-primary" />
            Riwayat Versi Lokal
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-primary-soft"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveSnapshot();
              }}
              placeholder="Label snapshot (mis. Sebelum revisi ERD)"
              className="h-8 min-w-0 flex-1 rounded-control border border-border bg-app px-2"
            />
            <button
              type="button"
              onClick={() => void handleSaveSnapshot()}
              className="flex h-8 items-center gap-1 rounded-control bg-primary px-3 font-medium text-white"
            >
              <Save className="h-3.5 w-3.5" />
              Simpan
            </button>
          </div>

          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {snapshots.length === 0 ? (
              <p className="py-6 text-center text-muted">
                Belum ada version snapshot untuk dokumen ini.
              </p>
            ) : (
              snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="flex items-center justify-between rounded-control border border-border px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{snap.label}</div>
                    <div className="font-mono text-[10px] text-muted">
                      {new Date(snap.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onRestore(parseDocumentFromJson(snap.payloadJson));
                      showToast(`Dipulihkan ke "${snap.label}"`);
                      onClose();
                    }}
                    className="ml-2 flex h-7 items-center gap-1 rounded-control border border-border px-2 hover:bg-primary-soft"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Pulihkan
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
