import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Check,
} from 'lucide-react';
import type { StandaloneLinePreset } from '@/core/store/useEditorStore';
import type { AlignMode } from '@/core/commands/nodeCommands';

export type MenuKey = 'file' | 'edit' | 'insert' | 'arrange' | 'view' | 'help';

export interface DesktopMenuBarProps {
  // File
  onNewDocument: () => void;
  onNewWindow: () => void;
  onOpenWelcome: () => void;
  onOpenFile: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onOpenHistory: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
  autoSaveEnabled: boolean;
  onToggleAutoSave: (enabled: boolean) => void;

  // Edit
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasClipboard: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onOpenFind: () => void;

  // Insert
  onAddPage: () => void;
  onInsertTextTool: () => void;
  onInsertConnectorTool: () => void;
  onInsertLine: (preset: StandaloneLinePreset) => void;
  onImportAsset: () => void;
  onOpenCustomShape: () => void;
  onOpenPowerTools: () => void;

  // Arrange
  selectedShapeCount: number;
  alignUnitCount: number;
  canGroup: boolean;
  canUngroup: boolean;
  anyLocked: boolean;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: 'horizontal' | 'vertical') => void;
  onSameSize: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onToggleLock: () => void;
  onAutoTidy: () => void;

  // View
  leftOpen: boolean;
  rightOpen: boolean;
  showMinimap: boolean;
  gridVisible: boolean;
  gridSnap: boolean;
  smartGuides: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitPage: () => void;
  onFitSelection: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleMinimap: () => void;
  onToggleGrid: () => void;
  onToggleSnap: () => void;
  onToggleGuides: () => void;
  onCycleTheme: () => void;

  // Help
  onOpenShortcuts: () => void;
  onOpenPalette: () => void;
  onLoadBenchmark: () => void;
}

const MENU_LABELS: Array<{ key: MenuKey; label: string }> = [
  { key: 'file', label: 'File' },
  { key: 'edit', label: 'Edit' },
  { key: 'insert', label: 'Insert' },
  { key: 'arrange', label: 'Arrange' },
  { key: 'view', label: 'View' },
  { key: 'help', label: 'Help' },
];

interface MenuRowProps {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  onClick: () => void;
}

const MenuRow: React.FC<MenuRowProps> = ({
  label,
  shortcut,
  disabled,
  checked,
  danger,
  onClick,
}) => (
  <button
    type="button"
    role="menuitem"
    disabled={disabled}
    onClick={onClick}
    className={`flex w-full items-center justify-between gap-6 whitespace-nowrap rounded-control px-2.5 py-1.5 text-left text-[11px] transition-colors disabled:opacity-40 ${
      danger ? 'text-danger hover:bg-danger/10' : 'text-ink hover:bg-app'
    }`}
  >
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
        {checked && <Check className="h-3 w-3 text-primary" />}
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </span>
    {shortcut && (
      <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted">
        {shortcut}
      </span>
    )}
  </button>
);

const MenuDivider: React.FC = () => <div className="my-1 h-px bg-border" />;

export const DesktopMenuBar: React.FC<DesktopMenuBarProps> = (props) => {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const run = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  return (
    <nav
      ref={barRef}
      aria-label="Menu Utama"
      className="relative flex shrink-0 items-center gap-0.5"
    >
      {MENU_LABELS.map(({ key, label }) => {
        const isOpen = openMenu === key;
        return (
          <div key={key} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpenMenu((cur) => (cur === key ? null : key))}
              onMouseEnter={() => {
                if (openMenu !== null && openMenu !== key) setOpenMenu(key);
              }}
              className={`h-6 whitespace-nowrap rounded-control px-2 text-[11px] font-medium transition-colors ${
                isOpen
                  ? 'bg-primary-soft text-primary'
                  : 'text-muted hover:bg-app hover:text-ink'
              }`}
            >
              {label}
            </button>

            {isOpen && (
              <div
                role="menu"
                className="absolute left-0 top-7 z-50 w-max min-w-[232px] rounded-card border border-border bg-panel p-1.5 shadow-dialog"
              >
                {key === 'file' && (
                  <>
                    <MenuRow
                      label="Dokumen Baru"
                      onClick={() => run(props.onNewDocument)}
                    />
                    <MenuRow
                      label="Jendela Baru"
                      shortcut="Ctrl+Shift+N"
                      onClick={() => run(props.onNewWindow)}
                    />
                    <MenuRow
                      label="Template & Beranda"
                      onClick={() => run(props.onOpenWelcome)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Buka File..."
                      shortcut="Ctrl+O"
                      onClick={() => run(props.onOpenFile)}
                    />
                    <MenuRow
                      label="Simpan"
                      shortcut="Ctrl+S"
                      onClick={() => run(props.onSave)}
                    />
                    <MenuRow
                      label="Simpan Sebagai..."
                      shortcut="Ctrl+Shift+S"
                      onClick={() => run(props.onSaveAs)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Auto-Save"
                      checked={props.autoSaveEnabled}
                      onClick={() => props.onToggleAutoSave(!props.autoSaveEnabled)}
                    />
                    <MenuRow
                      label="Riwayat Versi"
                      onClick={() => run(props.onOpenHistory)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Ekspor..."
                      shortcut="Ctrl+E"
                      onClick={() => run(props.onOpenExport)}
                    />
                    <MenuRow
                      label="Cetak..."
                      shortcut="Ctrl+P"
                      onClick={() => run(props.onPrint)}
                    />
                  </>
                )}

                {key === 'edit' && (
                  <>
                    <MenuRow
                      label="Urungkan"
                      shortcut="Ctrl+Z"
                      disabled={!props.canUndo}
                      onClick={() => run(props.onUndo)}
                    />
                    <MenuRow
                      label="Ulangi"
                      shortcut="Ctrl+Y"
                      disabled={!props.canRedo}
                      onClick={() => run(props.onRedo)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Potong"
                      shortcut="Ctrl+X"
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onCut)}
                    />
                    <MenuRow
                      label="Salin"
                      shortcut="Ctrl+C"
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onCopy)}
                    />
                    <MenuRow
                      label="Tempel"
                      shortcut="Ctrl+V"
                      disabled={!props.hasClipboard}
                      onClick={() => run(props.onPaste)}
                    />
                    <MenuRow
                      label="Duplikat"
                      shortcut="Ctrl+D"
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onDuplicate)}
                    />
                    <MenuRow
                      label="Hapus"
                      shortcut="Del"
                      danger
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onDelete)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Pilih Semua"
                      shortcut="Ctrl+A"
                      onClick={() => run(props.onSelectAll)}
                    />
                    <MenuRow
                      label="Cari & Ganti..."
                      shortcut="Ctrl+F"
                      onClick={() => run(props.onOpenFind)}
                    />
                  </>
                )}

                {key === 'insert' && (
                  <>
                    <MenuRow
                      label="Halaman Baru"
                      shortcut="Ctrl+N"
                      onClick={() => run(props.onAddPage)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Teks"
                      shortcut="T"
                      onClick={() => run(props.onInsertTextTool)}
                    />
                    <MenuRow
                      label="Konektor"
                      shortcut="C"
                      onClick={() => run(props.onInsertConnectorTool)}
                    />
                    <MenuRow
                      label="Garis Lurus"
                      shortcut="L"
                      onClick={() => run(() => props.onInsertLine('solid'))}
                    />
                    <MenuRow
                      label="Garis Panah"
                      onClick={() => run(() => props.onInsertLine('arrow'))}
                    />
                    <MenuRow
                      label="Garis Putus-putus"
                      onClick={() => run(() => props.onInsertLine('dashed'))}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Impor Gambar / SVG..."
                      onClick={() => run(props.onImportAsset)}
                    />
                    <MenuRow
                      label="Buat Custom Shape..."
                      onClick={() => run(props.onOpenCustomShape)}
                    />
                    <MenuRow
                      label="Power Tools..."
                      onClick={() => run(props.onOpenPowerTools)}
                    />
                  </>
                )}

                {key === 'arrange' && (
                  <>
                    <div className="px-2 pb-1.5 pt-1">
                      <div className="mb-1 flex items-center justify-between gap-4 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-muted">
                        <span>Object Align</span>
                        <span className="font-normal normal-case text-primary">
                          {props.selectedShapeCount === 0
                            ? 'Pilih objek'
                            : props.alignUnitCount <= 1
                              ? 'Terhadap Halaman'
                              : `${props.alignUnitCount} Unit`}
                        </span>
                      </div>
                      <div className="grid grid-cols-6 gap-1">
                        {(
                          [
                            ['left', 'Rata Kiri', AlignStartVertical],
                            ['center', 'Rata Tengah (H)', AlignCenterVertical],
                            ['right', 'Rata Kanan', AlignEndVertical],
                            ['top', 'Rata Atas', AlignStartHorizontal],
                            ['middle', 'Rata Tengah (V)', AlignCenterHorizontal],
                            ['bottom', 'Rata Bawah', AlignEndHorizontal],
                          ] as const
                        ).map(([mode, title, Icon]) => (
                          <button
                            key={mode}
                            type="button"
                            title={title}
                            disabled={props.selectedShapeCount === 0}
                            onClick={() => run(() => props.onAlign(mode))}
                            className="flex h-7 items-center justify-center rounded-control border border-border bg-app text-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary disabled:opacity-35"
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                      </div>
                    </div>
                    <MenuRow
                      label="Distribusi Horizontal"
                      disabled={props.alignUnitCount < 3}
                      onClick={() => run(() => props.onDistribute('horizontal'))}
                    />
                    <MenuRow
                      label="Distribusi Vertikal"
                      disabled={props.alignUnitCount < 3}
                      onClick={() => run(() => props.onDistribute('vertical'))}
                    />
                    <MenuRow
                      label="Samakan Ukuran"
                      disabled={props.selectedShapeCount < 2}
                      onClick={() => run(props.onSameSize)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Grup Objek"
                      shortcut="Ctrl+G"
                      disabled={!props.canGroup}
                      onClick={() => run(props.onGroup)}
                    />
                    <MenuRow
                      label="Pisah Grup"
                      shortcut="Ctrl+Shift+G"
                      disabled={!props.canUngroup}
                      onClick={() => run(props.onUngroup)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Bawa ke Depan"
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onBringToFront)}
                    />
                    <MenuRow
                      label="Kirim ke Belakang"
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onSendToBack)}
                    />
                    <MenuRow
                      label={props.anyLocked ? 'Buka Kunci' : 'Kunci Objek'}
                      disabled={!props.hasSelection}
                      onClick={() => run(props.onToggleLock)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Rapikan Konektor (Tidy)"
                      onClick={() => run(props.onAutoTidy)}
                    />
                  </>
                )}

                {key === 'view' && (
                  <>
                    <MenuRow
                      label="Perbesar"
                      shortcut="Ctrl++"
                      onClick={() => run(props.onZoomIn)}
                    />
                    <MenuRow
                      label="Perkecil"
                      shortcut="Ctrl+-"
                      onClick={() => run(props.onZoomOut)}
                    />
                    <MenuRow
                      label="Zoom 100%"
                      onClick={() => run(props.onZoomReset)}
                    />
                    <MenuRow
                      label="Pas Halaman"
                      shortcut="Ctrl+0"
                      onClick={() => run(props.onFitPage)}
                    />
                    <MenuRow
                      label="Pas Seleksi"
                      disabled={props.selectedShapeCount === 0}
                      onClick={() => run(props.onFitSelection)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Panel Library"
                      shortcut="Ctrl+\"
                      checked={props.leftOpen}
                      onClick={() => run(props.onToggleLeft)}
                    />
                    <MenuRow
                      label="Panel Inspector"
                      checked={props.rightOpen}
                      onClick={() => run(props.onToggleRight)}
                    />
                    <MenuRow
                      label="Minimap"
                      checked={props.showMinimap}
                      onClick={() => run(props.onToggleMinimap)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Tampilkan Grid"
                      checked={props.gridVisible}
                      onClick={() => run(props.onToggleGrid)}
                    />
                    <MenuRow
                      label="Snap to Grid"
                      checked={props.gridSnap}
                      onClick={() => run(props.onToggleSnap)}
                    />
                    <MenuRow
                      label="Smart Guides"
                      checked={props.smartGuides}
                      onClick={() => run(props.onToggleGuides)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Ganti Tema UI"
                      onClick={() => run(props.onCycleTheme)}
                    />
                  </>
                )}

                {key === 'help' && (
                  <>
                    <MenuRow
                      label="Pintasan Keyboard"
                      shortcut="?"
                      onClick={() => run(props.onOpenShortcuts)}
                    />
                    <MenuRow
                      label="Command Palette"
                      shortcut="Ctrl+K"
                      onClick={() => run(props.onOpenPalette)}
                    />
                    <MenuDivider />
                    <MenuRow
                      label="Benchmark 2.000 Shape"
                      onClick={() => run(props.onLoadBenchmark)}
                    />
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
};
