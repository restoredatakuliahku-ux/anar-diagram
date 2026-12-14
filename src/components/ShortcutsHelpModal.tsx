import React from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Keyboard, Sparkles, X } from 'lucide-react';

interface ShortcutRow {
  actionId: string;
  actionEn: string;
  win: string;
  mac: string;
}

const SHORTCUTS: ShortcutRow[] = [
  { actionId: 'Undo / Redo', actionEn: 'Undo / Redo', win: 'Ctrl+Z / Ctrl+Y', mac: '⌘Z / ⇧⌘Z' },
  { actionId: 'Simpan .ffd / Buka .ffd', actionEn: 'Save .ffd / Open .ffd', win: 'Ctrl+S / Ctrl+O', mac: '⌘S / ⌘O' },
  { actionId: 'Halaman Baru (New Page)', actionEn: 'New Page', win: 'Ctrl+N', mac: '⌘N' },
  { actionId: 'Ekspor (SVG/PNG/PDF)', actionEn: 'Export (SVG/PNG/PDF)', win: 'Ctrl+E', mac: '⌘E' },
  { actionId: 'Command Palette', actionEn: 'Command Palette', win: 'Ctrl+K', mac: '⌘K' },
  { actionId: 'Cari & Ganti Teks', actionEn: 'Find & Replace', win: 'Ctrl+F', mac: '⌘F' },
  { actionId: 'Duplikat / Group / Ungroup', actionEn: 'Duplicate / Group / Ungroup', win: 'Ctrl+D / Ctrl+G / Ctrl+Shift+G', mac: '⌘D / ⌘G / ⇧⌘G' },
  { actionId: 'Quick-Create Shape Terhubung', actionEn: 'Quick-Create Connected Shape', win: 'Tab', mac: 'Tab' },
  { actionId: 'Tool Pilih / Konektor / Garis / Teks / Pan', actionEn: 'Select / Connector / Line / Text / Pan', win: 'V / C / L / T / H', mac: 'V / C / L / T / H' },
  { actionId: 'Pan Sementara / Zoom Fit', actionEn: 'Temp Pan / Fit to Page', win: 'Space+Drag / Ctrl+0', mac: 'Space+Drag / ⌘0' },
  { actionId: 'Tutup/Buka Panel Library', actionEn: 'Toggle Library Panel', win: 'Ctrl+\\', mac: '⌘\\' },
  { actionId: 'Geser 1px / 10px', actionEn: 'Nudge 1px / 10px', win: 'Arrow / Shift+Arrow', mac: 'Arrow / Shift+Arrow' },
  { actionId: 'Edit Teks Inline', actionEn: 'Inline Text Edit', win: 'Double-Click', mac: 'Double-Click' },
];

export const ShortcutsHelpModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { i18n } = useTranslation();
  const isId = i18n.language !== 'en';

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shortcuts & Quick Start"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Keyboard className="h-4 w-4 text-primary" />
            {isId ? 'Panduan Cepat & Pintasan Keyboard (v1.0)' : 'Quick Start & Keyboard Shortcuts (v1.0)'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-primary-soft"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {/* 4-Step Quick Onboarding Tips */}
          <div className="rounded-card border border-primary/25 bg-primary-soft/40 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              {isId ? 'Mulai dalam 4 Langkah (< 3 Menit)' : 'Get Started in 4 Steps (< 3 Minutes)'}
            </div>
            <ol className="grid list-decimal grid-cols-1 gap-1.5 pl-4 sm:grid-cols-2">
              <li>
                {isId
                  ? 'Drag shape dari panel Library kiri atau double-click untuk menaruh di tengah.'
                  : 'Drag a shape from the left Library panel or double-click to place at center.'}
              </li>
              <li>
                {isId
                  ? 'Hover shape lalu tarik dari port biru, atau klik panah biru / tekan Tab untuk quick-create.'
                  : 'Hover a shape and drag from a blue port, or click a blue arrow / press Tab to quick-create.'}
              </li>
              <li>
                {isId
                  ? 'Double-click shape atau garis untuk edit teks inline; atur gaya di Inspector 4 tab.'
                  : 'Double-click any shape or connector to edit text inline; style via the 4-tab Inspector.'}
              </li>
              <li>
                {isId
                  ? 'Tekan Ctrl+S untuk simpan .ffd lokal, atau Ctrl+E untuk ekspor SVG / PNG / PDF.'
                  : 'Press Ctrl+S to save local .ffd, or Ctrl+E to export SVG / PNG / PDF.'}
              </li>
            </ol>
          </div>

          {/* Shortcut Table */}
          <div className="overflow-hidden rounded-card border border-border">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-app text-[11px] text-muted">
                  <th className="px-3 py-2 font-semibold">{isId ? 'Aksi' : 'Action'}</th>
                  <th className="px-3 py-2 font-semibold">Windows / Linux</th>
                  <th className="px-3 py-2 font-semibold">macOS</th>
                </tr>
              </thead>
              <tbody>
                {SHORTCUTS.map((row) => (
                  <tr key={row.win} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-1.5 font-medium">
                      {isId ? row.actionId : row.actionEn}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-muted">
                      {row.win}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-muted">
                      {row.mac}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted">
            <span className="flex items-center gap-1">
              <BookOpen className="h-3.5 w-3.5" />
              Nodo v1.4.0 · 100% Offline-First
            </span>
            <span>Tekan ? atau F1 kapan saja untuk membuka panduan ini</span>
          </div>
        </div>
      </div>
    </div>
  );
};
