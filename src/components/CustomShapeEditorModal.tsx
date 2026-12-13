import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  Lock,
  Maximize2,
  MousePointer2,
  Pencil,
  PenTool,
  Plus,
  Redo2,
  Save,
  Shapes,
  Sparkles,
  Target,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { CustomShapeRecord, CustomShapeVertex, Point, Port } from '@/core/model/types';
import {
  buildCustomShapeOutline,
  buildSvgPathFromVertices,
  createCustomShapeSlug,
  createDefaultCustomPorts,
  flipVertices,
  inferPortDirection,
  normalizeVerticesToBounds,
  simplifyFreehandPoints,
  VERTEX_STARTER_PRESETS,
} from '@/engine/shapes/customShapeStore';
import { parseCustomSvgShape } from '@/engine/io/importSanitizer';
import { useEditorStore } from '@/core/store/useEditorStore';

export type CustomShapeSaveTarget = 'project' | 'app' | 'both';
type StudioTool = 'edit' | 'pen' | 'freehand' | 'ports';

interface CanvasSnapshot {
  vertices: CustomShapeVertex[];
  closed: boolean;
  rawPathOverride: string | null;
}

export interface CustomShapeEditorModalProps {
  open: boolean;
  editingRecord?: CustomShapeRecord | null;
  editingScope?: CustomShapeSaveTarget;
  onClose: () => void;
  onSaveCustomShape: (
    record: CustomShapeRecord,
    targetScope: CustomShapeSaveTarget,
    insertOnCanvas: boolean
  ) => void;
  onDeleteCustomShape?: (shapeId: string, scope: CustomShapeSaveTarget) => void;
}

const STUDIO_BOX_W = 120;
const STUDIO_BOX_H = 100;

function snapNorm(val: number, enabled: boolean): number {
  const clamped = Math.max(-0.48, Math.min(0.48, val));
  if (!enabled) return Number(clamped.toFixed(3));
  return Number((Math.round(clamped * 20) / 20).toFixed(3));
}

export const CustomShapeEditorModal: React.FC<CustomShapeEditorModalProps> = ({
  open,
  editingRecord,
  editingScope = 'project',
  onClose,
  onSaveCustomShape,
  onDeleteCustomShape,
}) => {
  const showToast = useEditorStore((s) => s.showToast);

  const [name, setName] = useState('Shape Baru');
  const [fill, setFill] = useState('#EEF0FF');
  const [stroke, setStroke] = useState('#4F46E5');
  const [defaultW, setDefaultW] = useState(120);
  const [defaultH, setDefaultH] = useState(96);
  const [saveTarget, setSaveTarget] = useState<CustomShapeSaveTarget>('project');

  const [tool, setTool] = useState<StudioTool>('edit');
  const [activePresetId, setActivePresetId] = useState('rect');
  const [snapGrid, setSnapGrid] = useState(true);
  const [vertices, setVertices] = useState<CustomShapeVertex[]>(() =>
    VERTEX_STARTER_PRESETS[0].vertices.map((v) => ({ ...v }))
  );
  const [closed, setClosed] = useState(true);
  const [rawPathOverride, setRawPathOverride] = useState<string | null>(null);
  const [pathBoxW, setPathBoxW] = useState(STUDIO_BOX_W);
  const [pathBoxH, setPathBoxH] = useState(STUDIO_BOX_H);
  const [ports, setPorts] = useState<Port[]>(createDefaultCustomPorts);

  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(null);
  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
  const [freehandDraft, setFreehandDraft] = useState<Point[] | null>(null);
  const [showAdvancedPath, setShowAdvancedPath] = useState(false);

  const [undoStack, setUndoStack] = useState<CanvasSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CanvasSnapshot[]>([]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const svgFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setUndoStack([]);
    setRedoStack([]);
    setSelectedVertexIdx(null);
    setDraggingVertexIdx(null);
    setFreehandDraft(null);
    setShowAdvancedPath(false);

    if (editingRecord) {
      setName(editingRecord.name);
      setFill(editingRecord.fill || '#EEF0FF');
      setStroke(editingRecord.stroke || '#4F46E5');
      setDefaultW(editingRecord.defaultW || 120);
      setDefaultH(editingRecord.defaultH || 96);
      setSaveTarget(editingScope);
      setActivePresetId('');
      setPorts(
        editingRecord.ports?.length
          ? editingRecord.ports.map((p) => ({ ...p }))
          : createDefaultCustomPorts()
      );
      if (editingRecord.vertices && editingRecord.vertices.length >= 2) {
        setVertices(editingRecord.vertices.map((v) => ({ ...v })));
        setClosed(editingRecord.closed !== false);
        setRawPathOverride(null);
        setPathBoxW(STUDIO_BOX_W);
        setPathBoxH(STUDIO_BOX_H);
        setTool('edit');
      } else {
        setVertices([]);
        setClosed(true);
        setRawPathOverride(editingRecord.pathD);
        setPathBoxW(editingRecord.pathBoxW ?? editingRecord.defaultW ?? STUDIO_BOX_W);
        setPathBoxH(editingRecord.pathBoxH ?? editingRecord.defaultH ?? STUDIO_BOX_H);
        setTool('ports');
      }
    } else {
      setName('Shape Baru');
      setFill('#EEF0FF');
      setStroke('#4F46E5');
      setDefaultW(120);
      setDefaultH(96);
      setSaveTarget('project');
      setActivePresetId('rect');
      setVertices(VERTEX_STARTER_PRESETS[0].vertices.map((v) => ({ ...v })));
      setClosed(true);
      setRawPathOverride(null);
      setPathBoxW(STUDIO_BOX_W);
      setPathBoxH(STUDIO_BOX_H);
      setPorts(createDefaultCustomPorts());
      setTool('edit');
    }
  }, [open, editingRecord, editingScope]);

  const pushUndoSnapshot = () => {
    setUndoStack((prev) => [
      ...prev.slice(-39),
      {
        vertices: vertices.map((v) => ({ ...v })),
        closed,
        rawPathOverride,
      },
    ]);
    setRedoStack([]);
  };

  const handleStudioUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    setRedoStack((r) => [
      ...r,
      { vertices: vertices.map((v) => ({ ...v })), closed, rawPathOverride },
    ]);
    setUndoStack((u) => u.slice(0, -1));
    setVertices(prevSnap.vertices);
    setClosed(prevSnap.closed);
    setRawPathOverride(prevSnap.rawPathOverride);
    setSelectedVertexIdx(null);
  };

  const handleStudioRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    setUndoStack((u) => [
      ...u,
      { vertices: vertices.map((v) => ({ ...v })), closed, rawPathOverride },
    ]);
    setRedoStack((r) => r.slice(0, -1));
    setVertices(nextSnap.vertices);
    setClosed(nextSnap.closed);
    setRawPathOverride(nextSnap.rawPathOverride);
    setSelectedVertexIdx(null);
  };

  const activePathD = useMemo(() => {
    if (rawPathOverride !== null) {
      return buildCustomShapeOutline(
        { pathD: rawPathOverride, pathBoxW, pathBoxH },
        STUDIO_BOX_W,
        STUDIO_BOX_H
      );
    }
    if (vertices.length === 0) return '';
    return buildSvgPathFromVertices(vertices, STUDIO_BOX_W, STUDIO_BOX_H, closed);
  }, [rawPathOverride, pathBoxW, pathBoxH, vertices, closed]);

  const edgeMidpoints = useMemo(() => {
    if (rawPathOverride !== null || vertices.length < 2) return [];
    const mids: Array<{ insertAt: number; x: number; y: number }> = [];
    const count = closed ? vertices.length : vertices.length - 1;
    for (let i = 0; i < count; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      mids.push({
        insertAt: i + 1,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      });
    }
    return mids;
  }, [rawPathOverride, vertices, closed]);

  if (!open) return null;

  const clientToNorm = (e: React.PointerEvent | React.MouseEvent): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * 136 - 68;
    const vy = ((e.clientY - rect.top) / rect.height) * 116 - 58;
    return { x: vx / STUDIO_BOX_W, y: vy / STUDIO_BOX_H };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const pt = clientToNorm(e);

    if (tool === 'ports') {
      const nx = Math.max(0, Math.min(1, Number((pt.x + 0.5).toFixed(2))));
      const ny = Math.max(0, Math.min(1, Number((pt.y + 0.5).toFixed(2))));
      const existingIdx = ports.findIndex((p) => Math.hypot(p.nx - nx, p.ny - ny) < 0.08);
      if (existingIdx >= 0 && ports.length > 1) {
        setPorts(ports.filter((_, i) => i !== existingIdx));
        return;
      }
      setPorts([
        ...ports,
        {
          id: `cp-${Date.now().toString(36).slice(-3)}-${ports.length + 1}`,
          nx,
          ny,
          direction: inferPortDirection(nx, ny),
          maxConnections: null,
        },
      ]);
      return;
    }

    if (tool === 'pen') {
      const sx = snapNorm(pt.x, snapGrid);
      const sy = snapNorm(pt.y, snapGrid);
      if (
        vertices.length >= 3 &&
        !closed &&
        Math.hypot(vertices[0].x - sx, vertices[0].y - sy) < 0.075
      ) {
        pushUndoSnapshot();
        setClosed(true);
        setTool('edit');
        return;
      }
      pushUndoSnapshot();
      setRawPathOverride(null);
      setActivePresetId('');
      if (closed && vertices.length >= 3) {
        setVertices([{ x: sx, y: sy }]);
        setClosed(false);
        setSelectedVertexIdx(0);
      } else {
        const next = [...vertices, { x: sx, y: sy }];
        setVertices(next);
        setSelectedVertexIdx(next.length - 1);
      }
      return;
    }

    if (tool === 'freehand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setRawPathOverride(null);
      setActivePresetId('');
      setFreehandDraft([{ x: pt.x, y: pt.y }]);
      return;
    }

    setSelectedVertexIdx(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToNorm(e);
    if (draggingVertexIdx !== null) {
      const sx = snapNorm(pt.x, snapGrid);
      const sy = snapNorm(pt.y, snapGrid);
      setVertices((prev) =>
        prev.map((v, idx) => (idx === draggingVertexIdx ? { ...v, x: sx, y: sy } : v))
      );
      return;
    }
    if (freehandDraft) {
      const last = freehandDraft[freehandDraft.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.015) {
        setFreehandDraft((prev) => (prev ? [...prev, { x: pt.x, y: pt.y }] : null));
      }
    }
  };

  const handleCanvasPointerUp = () => {
    if (draggingVertexIdx !== null) {
      setDraggingVertexIdx(null);
    }
    if (freehandDraft) {
      if (freehandDraft.length >= 3) {
        pushUndoSnapshot();
        const simplified = simplifyFreehandPoints(freehandDraft, 0.028);
        setVertices(simplified);
        setClosed(true);
        setRawPathOverride(null);
        setTool('edit');
      }
      setFreehandDraft(null);
    }
  };

  const handleImportSvgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = parseCustomSvgShape(await file.text());
      if (parsed.pathStrings.length === 0) {
        showToast('File SVG tidak memiliki elemen <path> yang dapat diedit');
        return;
      }
      pushUndoSnapshot();
      setVertices([]);
      setRawPathOverride(parsed.pathStrings.join(' '));
      setPathBoxW(parsed.width);
      setPathBoxH(parsed.height);
      setActivePresetId('');
      if (name === 'Shape Baru') setName(file.name.replace(/\.svg$/i, ''));
      showToast(`Path SVG "${file.name}" dimuat`);
    } catch (err) {
      showToast(`Gagal memuat SVG: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCommitSave = (insertOnCanvas: boolean) => {
    const cleanName = name.trim() || 'Shape Kustom';
    const hasVerts = rawPathOverride === null && vertices.length >= 2;
    const finalPathD = hasVerts
      ? buildSvgPathFromVertices(vertices, STUDIO_BOX_W, STUDIO_BOX_H, closed)
      : rawPathOverride?.trim() ||
        buildSvgPathFromVertices(
          VERTEX_STARTER_PRESETS[0].vertices,
          STUDIO_BOX_W,
          STUDIO_BOX_H,
          true
        );

    if (!finalPathD) {
      showToast('Gambar minimal 2 titik pada kanvas terlebih dahulu');
      return;
    }

    const slug = editingRecord?.id ?? createCustomShapeSlug(cleanName);
    const record: CustomShapeRecord = {
      id: slug,
      name: cleanName,
      scope: saveTarget === 'app' ? 'app' : 'project',
      defaultW: Math.max(48, Math.round(defaultW)),
      defaultH: Math.max(40, Math.round(defaultH)),
      fill,
      stroke,
      strokeWidth: 1.5,
      vertices: hasVerts ? vertices.map((v) => ({ ...v })) : undefined,
      closed,
      pathD: finalPathD,
      pathBoxW: hasVerts ? STUDIO_BOX_W : pathBoxW,
      pathBoxH: hasVerts ? STUDIO_BOX_H : pathBoxH,
      ports: ports.map((p) => ({ ...p })),
      updatedAt: new Date().toISOString(),
    };

    onSaveCustomShape(record, saveTarget, insertOnCanvas);
    onClose();
  };

  const selectedVertex =
    selectedVertexIdx !== null ? vertices[selectedVertexIdx] ?? null : null;

  const scopeHint =
    saveTarget === 'project'
      ? 'Tersimpan di dokumen .ffd ini (ikut terbawa saat file dibagikan).'
      : saveTarget === 'app'
        ? 'Tersedia otomatis di seluruh project & dokumen baru.'
        : 'Tersimpan di dokumen .ffd ini sekaligus global di aplikasi.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Shape Studio"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-[820px] flex-col overflow-hidden rounded-dialog border border-border bg-panel text-xs shadow-dialog"
      >
        {/* Minimal Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Shapes className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">
              {editingRecord ? `Edit Shape — ${editingRecord.name}` : 'Custom Shape Studio'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-control text-muted hover:bg-primary-soft hover:text-ink"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clean 2-Column Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-[1fr_268px]">
          {/* LEFT: Minimal Drawing Workspace */}
          <div className="flex flex-col gap-3">
            {/* Single-Row Unified Toolbar */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-control border border-border bg-app p-0.5">
                {(
                  [
                    { id: 'edit', label: 'Edit', icon: MousePointer2, tip: 'Geser & ubah titik sudut' },
                    { id: 'pen', label: 'Pen', icon: PenTool, tip: 'Klik kanvas untuk gambar poligon' },
                    { id: 'freehand', label: 'Bebas', icon: Pencil, tip: 'Gambar bebas dengan mouse' },
                    { id: 'ports', label: `Port (${ports.length})`, icon: Target, tip: 'Tambah / hapus port konektor' },
                  ] as const
                ).map(({ id, label, icon: Icon, tip }) => (
                  <button
                    key={id}
                    type="button"
                    title={tip}
                    onClick={() => setTool(id)}
                    className={`flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors ${
                      tool === id
                        ? 'bg-panel text-primary shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 rounded-control border border-border bg-app p-0.5">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleStudioUndo}
                  title="Undo kanvas"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-panel hover:text-ink disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleStudioRedo}
                  title="Redo kanvas"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-panel hover:text-ink disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
                <div className="mx-0.5 h-4 w-px bg-border" />
                <button
                  type="button"
                  onClick={() => setSnapGrid((v) => !v)}
                  title={snapGrid ? 'Snap Grid: Aktif' : 'Snap Grid: Mati'}
                  className={`flex h-7 w-7 items-center justify-center rounded-[5px] ${
                    snapGrid
                      ? 'bg-panel text-primary shadow-sm'
                      : 'text-muted hover:bg-panel hover:text-ink'
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={vertices.length < 2}
                  onClick={() => {
                    pushUndoSnapshot();
                    setVertices((prev) => flipVertices(prev, 'x'));
                  }}
                  title="Flip Horizontal"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-panel hover:text-ink disabled:opacity-30"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={vertices.length < 2}
                  onClick={() => {
                    pushUndoSnapshot();
                    setVertices((prev) => flipVertices(prev, 'y'));
                  }}
                  title="Flip Vertical"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-panel hover:text-ink disabled:opacity-30"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={vertices.length < 2}
                  onClick={() => {
                    pushUndoSnapshot();
                    setVertices((prev) => normalizeVerticesToBounds(prev));
                  }}
                  title="Auto-Fit & Tengah"
                  className="flex h-7 w-7 items-center justify-center rounded-[5px] text-muted hover:bg-panel hover:text-ink disabled:opacity-30"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={vertices.length < 3}
                  onClick={() => {
                    pushUndoSnapshot();
                    setClosed((c) => !c);
                  }}
                  title={closed ? 'Bentuk Tertutup (klik untuk buka garis)' : 'Garis Terbuka (klik untuk tutup)'}
                  className={`flex h-7 w-7 items-center justify-center rounded-[5px] disabled:opacity-30 ${
                    closed
                      ? 'text-muted hover:bg-panel hover:text-ink'
                      : 'bg-panel text-primary shadow-sm'
                  }`}
                >
                  {closed ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            {/* Airy SVG Drawing Canvas */}
            <div className="overflow-hidden rounded-card border border-border bg-white dark:bg-slate-950">
              <svg
                ref={svgRef}
                viewBox="-68 -58 136 116"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onContextMenu={(e) => e.preventDefault()}
                className={`block h-[270px] w-full select-none ${
                  tool === 'pen' || tool === 'freehand' || tool === 'ports'
                    ? 'cursor-crosshair'
                    : 'cursor-default'
                }`}
              >
                <defs>
                  <pattern
                    id="studio-grid"
                    width="6"
                    height="5"
                    patternUnits="userSpaceOnUse"
                    x="-60"
                    y="-50"
                  >
                    <circle cx="0.5" cy="0.5" r="0.42" fill="#CBD5E1" />
                  </pattern>
                </defs>
                <rect x="-68" y="-58" width="136" height="116" fill="url(#studio-grid)" />
                <rect
                  x={-STUDIO_BOX_W / 2}
                  y={-STUDIO_BOX_H / 2}
                  width={STUDIO_BOX_W}
                  height={STUDIO_BOX_H}
                  fill="none"
                  stroke="#CBD5E1"
                  strokeWidth={0.5}
                  strokeDasharray="2 2"
                />
                <line x1="-60" y1="0" x2="60" y2="0" stroke="#F1F5F9" strokeWidth={0.5} />
                <line x1="0" y1="-50" x2="0" y2="50" stroke="#F1F5F9" strokeWidth={0.5} />

                {activePathD && (
                  <path
                    d={activePathD}
                    fill={closed || rawPathOverride !== null ? fill : 'none'}
                    stroke={stroke}
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {freehandDraft && freehandDraft.length > 1 && (
                  <polyline
                    points={freehandDraft
                      .map(
                        (p) =>
                          `${(p.x * STUDIO_BOX_W).toFixed(1)},${(p.y * STUDIO_BOX_H).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth={1.6}
                    strokeDasharray="2 1.5"
                  />
                )}

                {tool === 'edit' &&
                  rawPathOverride === null &&
                  edgeMidpoints.map((m) => (
                    <circle
                      key={`mid-${m.insertAt}`}
                      cx={m.x * STUDIO_BOX_W}
                      cy={m.y * STUDIO_BOX_H}
                      r={2}
                      fill="#FFFFFF"
                      stroke="#0EA5E9"
                      strokeWidth={0.9}
                      className="cursor-pointer opacity-70 hover:opacity-100"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        pushUndoSnapshot();
                        const next = [...vertices];
                        next.splice(m.insertAt, 0, {
                          x: Number(m.x.toFixed(3)),
                          y: Number(m.y.toFixed(3)),
                        });
                        setVertices(next);
                        setSelectedVertexIdx(m.insertAt);
                        setDraggingVertexIdx(m.insertAt);
                      }}
                    />
                  ))}

                {(tool === 'edit' || tool === 'pen') &&
                  rawPathOverride === null &&
                  vertices.map((v, idx) => {
                    const isSel = selectedVertexIdx === idx;
                    const isCloseTarget =
                      tool === 'pen' && !closed && idx === 0 && vertices.length >= 3;
                    return (
                      <circle
                        key={`v-${idx}`}
                        cx={v.x * STUDIO_BOX_W}
                        cy={v.y * STUDIO_BOX_H}
                        r={isSel || isCloseTarget ? 3.7 : 2.9}
                        fill={
                          isCloseTarget
                            ? '#10B981'
                            : v.smooth
                              ? '#8B5CF6'
                              : isSel
                                ? '#4F46E5'
                                : '#FFFFFF'
                        }
                        stroke={isSel ? '#FFFFFF' : '#4F46E5'}
                        strokeWidth={1.1}
                        className="cursor-move"
                        onPointerDown={(e) => {
                          if (tool === 'pen') return;
                          e.stopPropagation();
                          if (e.button === 2) {
                            if (vertices.length > 2) {
                              pushUndoSnapshot();
                              setVertices(vertices.filter((_, i) => i !== idx));
                              setSelectedVertexIdx(null);
                            }
                            return;
                          }
                          pushUndoSnapshot();
                          setSelectedVertexIdx(idx);
                          setDraggingVertexIdx(idx);
                        }}
                      />
                    );
                  })}

                {ports.map((p) => (
                  <circle
                    key={p.id}
                    cx={(p.nx - 0.5) * STUDIO_BOX_W}
                    cy={(p.ny - 0.5) * STUDIO_BOX_H}
                    r={tool === 'ports' ? 3.5 : 2.2}
                    fill="#0EA5E9"
                    stroke="#FFFFFF"
                    strokeWidth={1}
                    className={
                      tool === 'ports' ? 'cursor-pointer' : 'pointer-events-none opacity-75'
                    }
                  />
                ))}
              </svg>

              {/* Slim Contextual Canvas Footer (1 clean row) */}
              <div className="flex min-h-[34px] items-center justify-between gap-2 border-t border-border bg-app/70 px-3 py-1.5 text-[11px] text-muted">
                {tool === 'edit' && selectedVertex !== null && selectedVertexIdx !== null ? (
                  <div className="flex w-full items-center gap-2">
                    <span className="font-medium text-primary">
                      Titik #{selectedVertexIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot();
                        setVertices((prev) =>
                          prev.map((v, i) =>
                            i === selectedVertexIdx ? { ...v, smooth: !v.smooth } : v
                          )
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        selectedVertex.smooth
                          ? 'border-primary bg-primary text-white'
                          : 'border-border bg-panel text-ink hover:bg-primary-soft'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      {selectedVertex.smooth ? 'Lengkung' : 'Tajam'}
                    </button>
                    <button
                      type="button"
                      disabled={vertices.length <= 2}
                      onClick={() => {
                        pushUndoSnapshot();
                        setVertices((prev) => prev.filter((_, i) => i !== selectedVertexIdx));
                        setSelectedVertexIdx(null);
                      }}
                      className="ml-auto rounded px-2 py-0.5 text-[11px] text-danger hover:bg-danger/10 disabled:opacity-35"
                    >
                      Hapus titik
                    </button>
                  </div>
                ) : (
                  <span className="truncate">
                    {tool === 'edit' &&
                      'Drag titik sudut · Klik titik biru garis untuk tambah · Klik kanan hapus'}
                    {tool === 'pen' &&
                      'Klik kanvas untuk menambah sudut · Klik titik hijau untuk menutup'}
                    {tool === 'freehand' &&
                      'Tahan mouse & gambar bebas — otomatis dihaluskan'}
                    {tool === 'ports' && 'Klik tepi bentuk untuk tambah atau hapus port koneksi'}
                  </span>
                )}
              </div>
            </div>

            {/* Single-Row Starter & Import Bar (Zero Clutter) */}
            <div className="flex items-center gap-2">
              <select
                aria-label="Bentuk Dasar"
                value={activePresetId}
                onChange={(e) => {
                  const id = e.target.value;
                  const preset = VERTEX_STARTER_PRESETS.find((p) => p.id === id);
                  if (!preset) return;
                  pushUndoSnapshot();
                  setActivePresetId(preset.id);
                  setVertices(preset.vertices.map((v) => ({ ...v })));
                  setClosed(preset.closed);
                  setRawPathOverride(null);
                  setPathBoxW(STUDIO_BOX_W);
                  setPathBoxH(STUDIO_BOX_H);
                  setSelectedVertexIdx(null);
                  setTool('edit');
                }}
                className="h-8 flex-1 rounded-control border border-border bg-app px-2.5 text-xs"
              >
                <option value="">Bentuk Dasar (Editable)...</option>
                {VERTEX_STARTER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    Dasar: {preset.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  pushUndoSnapshot();
                  setActivePresetId('');
                  setVertices([]);
                  setClosed(false);
                  setRawPathOverride(null);
                  setSelectedVertexIdx(null);
                  setTool('pen');
                }}
                className="flex h-8 shrink-0 items-center gap-1 rounded-control border border-border px-2.5 text-[11px] font-medium hover:border-primary hover:bg-primary-soft"
              >
                <Plus className="h-3.5 w-3.5 text-primary" />
                Kosong
              </button>

              <button
                type="button"
                onClick={() => svgFileInputRef.current?.click()}
                className="flex h-8 shrink-0 items-center gap-1 rounded-control border border-border px-2.5 text-[11px] font-medium hover:border-primary hover:bg-primary-soft"
              >
                <Upload className="h-3.5 w-3.5 text-muted" />
                Impor SVG
              </button>
              <input
                ref={svgFileInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                onChange={(e) => void handleImportSvgFile(e)}
                className="hidden"
              />
            </div>
          </div>

          {/* RIGHT: Minimalist Properties Sidebar */}
          <div className="flex flex-col gap-4">
            <label className="space-y-1.5">
              <span className="text-[11px] font-medium text-muted">Nama Shape</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. Gateway Khusus"
                className="h-8 w-full rounded-control border border-border bg-app px-2.5 text-xs focus:border-primary focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted">Fill</span>
                <div className="flex h-8 items-center gap-2 rounded-control border border-border bg-app px-2">
                  <input
                    type="color"
                    value={fill}
                    onChange={(e) => setFill(e.target.value)}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] uppercase text-muted">{fill}</span>
                </div>
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted">Garis</span>
                <div className="flex h-8 items-center gap-2 rounded-control border border-border bg-app px-2">
                  <input
                    type="color"
                    value={stroke}
                    onChange={(e) => setStroke(e.target.value)}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] uppercase text-muted">{stroke}</span>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted">Lebar (px)</span>
                <input
                  type="number"
                  min={48}
                  max={480}
                  value={defaultW}
                  onChange={(e) => setDefaultW(Math.max(48, Number(e.target.value) || 120))}
                  className="h-8 w-full rounded-control border border-border bg-app px-2.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted">Tinggi (px)</span>
                <input
                  type="number"
                  min={40}
                  max={480}
                  value={defaultH}
                  onChange={(e) => setDefaultH(Math.max(40, Number(e.target.value) || 96))}
                  className="h-8 w-full rounded-control border border-border bg-app px-2.5 font-mono text-xs"
                />
              </label>
            </div>

            {/* Minimalist 3-Segment Storage Scope Selector */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-muted">Simpan di</span>
              <div className="grid grid-cols-3 rounded-control border border-border bg-app p-0.5">
                {(
                  [
                    { id: 'project', label: 'Project' },
                    { id: 'app', label: 'Aplikasi' },
                    { id: 'both', label: 'Keduanya' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSaveTarget(opt.id)}
                    className={`h-7 rounded-[5px] text-[11px] font-medium transition-colors ${
                      saveTarget === opt.id
                        ? 'bg-panel text-primary shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-muted">{scopeHint}</p>
            </div>

            {/* Collapsible Advanced SVG Path */}
            <div className="rounded-control border border-border">
              <button
                type="button"
                onClick={() => setShowAdvancedPath((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-muted hover:text-ink"
              >
                <span>SVG Path (Lanjut)</span>
                {showAdvancedPath ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
              {showAdvancedPath && (
                <div className="border-t border-border p-2.5">
                  <textarea
                    rows={3}
                    value={rawPathOverride ?? activePathD}
                    onChange={(e) => {
                      setRawPathOverride(e.target.value);
                      setPathBoxW(STUDIO_BOX_W);
                      setPathBoxH(STUDIO_BOX_H);
                    }}
                    className="w-full rounded border border-border bg-app p-2 font-mono text-[10px] focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Clean Aligned Modal Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border bg-app/50 px-5 py-3">
          <div>
            {editingRecord && onDeleteCustomShape && (
              <button
                type="button"
                onClick={() => {
                  onDeleteCustomShape(editingRecord.id, editingScope);
                  onClose();
                }}
                className="flex h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-danger hover:bg-danger/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Shape
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-control px-3 text-xs text-muted hover:bg-primary-soft hover:text-ink"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => handleCommitSave(false)}
              className="flex h-8 items-center gap-1.5 rounded-control border border-border bg-panel px-3 text-xs font-medium hover:border-primary hover:text-primary"
            >
              <Save className="h-3.5 w-3.5" />
              {editingRecord ? 'Simpan' : 'Simpan ke Library'}
            </button>
            <button
              type="button"
              onClick={() => handleCommitSave(true)}
              className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Simpan &amp; Pakai
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
