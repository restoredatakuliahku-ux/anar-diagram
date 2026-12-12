import React, { useState } from 'react';
import { Plus, Shapes, X } from 'lucide-react';
import type { Port } from '@/core/model/types';
import { registerCustomShape } from '@/engine/shapes/shapeRegistry';
import { useEditorStore } from '@/core/store/useEditorStore';

const PATH_TEMPLATES = [
  {
    name: 'Shield',
    d: 'M -55 -40 H 55 V 4 C 55 32 0 48 0 48 C 0 48 -55 32 -55 4 Z',
  },
  {
    name: 'Pentagon',
    d: 'M 0 -45 L 58 -10 L 36 45 L -36 45 L -58 -10 Z',
  },
  {
    name: 'Trapezoid',
    d: 'M -40 -36 H 40 L 60 36 H -60 Z',
  },
];

export const CustomShapeEditorModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onShapeRegistered: (shapeType: string) => void;
}> = ({ open, onClose, onShapeRegistered }) => {
  const showToast = useEditorStore((s) => s.showToast);

  const [name, setName] = useState('Custom Shield');
  const [pathD, setPathD] = useState(PATH_TEMPLATES[0].d);
  const [fill, setFill] = useState('#EEF0FF');
  const [stroke, setStroke] = useState('#4F46E5');
  const [ports, setPorts] = useState<Port[]>([
    { id: 'p-n', nx: 0.5, ny: 0, direction: 'N', maxConnections: null },
    { id: 'p-e', nx: 1, ny: 0.5, direction: 'E', maxConnections: null },
    { id: 'p-s', nx: 0.5, ny: 1, direction: 'S', maxConnections: null },
    { id: 'p-w', nx: 0, ny: 0.5, direction: 'W', maxConnections: null },
  ]);

  if (!open) return null;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, Number(((e.clientX - rect.left) / rect.width).toFixed(2))));
    const ny = Math.max(0, Math.min(1, Number(((e.clientY - rect.top) / rect.height).toFixed(2))));
    // Toggle off if clicked near existing port
    const existingIdx = ports.findIndex(
      (p) => Math.hypot(p.nx - nx, p.ny - ny) < 0.08
    );
    if (existingIdx >= 0 && ports.length > 1) {
      setPorts(ports.filter((_, i) => i !== existingIdx));
      return;
    }
    setPorts([
      ...ports,
      {
        id: `cp-${ports.length + 1}`,
        nx,
        ny,
        direction: 'any',
        maxConnections: null,
      },
    ]);
  };

  const handleSave = () => {
    const slug = `custom-${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || Date.now().toString(36)}`;
    const savedPorts = ports.map((p) => ({ ...p }));
    const savedPath = pathD.trim() || PATH_TEMPLATES[0].d;

    registerCustomShape({
      type: slug,
      category: 'general',
      labelId: name.trim() || 'Custom Shape',
      labelEn: name.trim() || 'Custom Shape',
      defaultW: 120,
      defaultH: 96,
      defaultText: name.trim() || 'Custom',
      defaultStyle: {
        fill,
        fillType: 'solid',
        stroke,
        strokeWidth: 1.5,
        strokeDash: 'solid',
        opacity: 1,
        cornerRadius: 0,
      },
      createPorts: () => savedPorts.map((p) => ({ ...p })),
      buildIR: () => ({ outline: savedPath }),
    });

    showToast(`Shape kustom "${name}" ditambahkan ke Library`);
    onShapeRegistered(slug);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Shape Editor"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Shapes className="h-4 w-4 text-primary" />
            Custom Shape &amp; Port Editor (v1.2)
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
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-muted">Nama Shape</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-7 w-full rounded-control border border-border bg-app px-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-1">
                <span className="text-muted">Fill</span>
                <input
                  type="color"
                  value={fill}
                  onChange={(e) => setFill(e.target.value)}
                  className="h-7 w-full cursor-pointer rounded-control border border-border bg-app p-0.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted">Stroke</span>
                <input
                  type="color"
                  value={stroke}
                  onChange={(e) => setStroke(e.target.value)}
                  className="h-7 w-full cursor-pointer rounded-control border border-border bg-app p-0.5"
                />
              </label>
            </div>
          </div>

          {/* Preset Path Templates */}
          <div className="flex items-center gap-1.5">
            <span className="text-muted">Template Path:</span>
            {PATH_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => setPathD(tpl.d)}
                className="rounded-control border border-border px-2 py-0.5 hover:bg-primary-soft"
              >
                {tpl.name}
              </button>
            ))}
          </div>

          {/* Interactive Mini Canvas for Port Placement */}
          <div className="flex flex-col items-center rounded-card border border-border bg-canvas p-3">
            <svg
              viewBox="-70 -56 140 112"
              onClick={handleSvgClick}
              className="h-40 w-52 cursor-crosshair overflow-visible"
            >
              <path d={pathD} fill={fill} stroke={stroke} strokeWidth={2} />
              {ports.map((p) => (
                <circle
                  key={p.id}
                  cx={(p.nx - 0.5) * 120}
                  cy={(p.ny - 0.5) * 96}
                  r={4.5}
                  fill="#0EA5E9"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              ))}
            </svg>
            <span className="mt-1 text-[11px] text-muted">
              Klik kanvas untuk menambah/hapus port koneksi ({ports.length} port)
            </span>
          </div>

          <label className="block space-y-1">
            <span className="text-muted">SVG Path `d` (koordinat lokal terpusat)</span>
            <input
              type="text"
              value={pathD}
              onChange={(e) => setPathD(e.target.value)}
              className="h-7 w-full rounded-control border border-border bg-app px-2 font-mono text-[11px]"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-control border border-border px-3 hover:bg-primary-soft"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex h-8 items-center gap-1 rounded-control bg-primary px-3 font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Simpan &amp; Masukkan ke Kanvas
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
