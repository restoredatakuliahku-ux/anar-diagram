import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  GitBranch,
  Globe,
  Moon,
  Redo2,
  Sun,
  Undo2,
  Zap,
} from 'lucide-react';
import {
  createAddNodesCommand,
  useDocumentStore,
} from '@/core/store/useDocumentStore';
import { createDefaultPorts, type Point, type ShapeNode } from '@/core/model/types';
import { createStressBenchmarkDocument } from '@/engine/benchmarkFixture';
import {
  renderDocumentToCanvas,
  type RenderTelemetry,
  type ViewportState,
} from '@/engine/renderer/canvasPocRenderer';
import type {
  ObstacleRect,
  RouteRequestItem,
  WorkerRouteResponse,
} from '@/engine/router/orthogonalRouter';

export const Phase0Workbench: React.FC = () => {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.document);
  const history = useDocumentStore((s) => s.history);
  const dispatch = useDocumentStore((s) => s.dispatch);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);
  const replaceDocument = useDocumentStore((s) => s.replaceDocument);

  const [isDark, setIsDark] = useState(false);
  const [viewport, setViewport] = useState<ViewportState>({
    offsetX: 60,
    offsetY: 60,
    zoom: 1,
  });
  const [telemetry, setTelemetry] = useState<RenderTelemetry>({
    frameTimeMs: 0,
    visibleShapes: 0,
    visibleConnectors: 0,
    totalShapes: 0,
    totalConnectors: 0,
  });
  const [fps, setFps] = useState(60);
  const [workerMs, setWorkerMs] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isPanningRef = useRef(false);
  const lastPointerRef = useRef<Point>({ x: 0, y: 0 });
  const routedMapRef = useRef<Map<string, Point[]>>(new Map());
  const revisionRef = useRef(0);
  const workerRef = useRef<Worker | null>(null);

  // Apply light/dark root class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Seed a small starter flowchart on first mount
  useEffect(() => {
    const initialNodes = doc.pages[0]?.layers[0]?.nodes ?? [];
    if (initialNodes.length > 0) return;

    const starterShapes: ShapeNode[] = [
      {
        id: 'start-1',
        kind: 'shape',
        shapeType: 'process',
        x: 120,
        y: 100,
        w: 140,
        h: 56,
        rotation: 0,
        style: { fill: '#EEF0FF', fillType: 'solid', stroke: '#4F46E5', strokeWidth: 1.5, cornerRadius: 10 },
        text: { content: 'Start', color: '#1B1F27', fontSize: 13 },
        ports: createDefaultPorts(),
      },
      {
        id: 'decision-1',
        kind: 'shape',
        shapeType: 'decision',
        x: 340,
        y: 88,
        w: 140,
        h: 80,
        rotation: 0,
        style: { fill: '#E0F2FE', fillType: 'solid', stroke: '#0EA5E9', strokeWidth: 1.5, cornerRadius: 6 },
        text: { content: 'Valid?', color: '#1B1F27', fontSize: 13 },
        ports: createDefaultPorts(),
      },
      {
        id: 'end-1',
        kind: 'shape',
        shapeType: 'process',
        x: 560,
        y: 100,
        w: 140,
        h: 56,
        rotation: 0,
        style: { fill: '#DCFCE7', fillType: 'solid', stroke: '#10B981', strokeWidth: 1.5, cornerRadius: 10 },
        text: { content: 'Done', color: '#1B1F27', fontSize: 13 },
        ports: createDefaultPorts(),
      },
    ];

    dispatch(
      createAddNodesCommand(
        [
          ...starterShapes,
          {
            id: 'conn-1',
            kind: 'connector',
            from: { kind: 'port', shapeId: 'start-1', portId: 'e' },
            to: { kind: 'port', shapeId: 'decision-1', portId: 'w' },
            routing: 'orthogonal',
            waypoints: [],
            style: { stroke: '#64748B', strokeWidth: 1.5 },
            arrowStart: 'none',
            arrowEnd: 'arrow',
          },
          {
            id: 'conn-2',
            kind: 'connector',
            from: { kind: 'port', shapeId: 'decision-1', portId: 'e' },
            to: { kind: 'port', shapeId: 'end-1', portId: 'w' },
            routing: 'orthogonal',
            waypoints: [],
            style: { stroke: '#64748B', strokeWidth: 1.5 },
            arrowStart: 'none',
            arrowEnd: 'arrow',
          },
        ],
        'Seed starter flowchart'
      )
    );
  }, [dispatch, doc.pages]);

  // Setup routing Web Worker (ADR-0003)
  useEffect(() => {
    const worker = new Worker(
      new URL('../engine/router/routing.worker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<WorkerRouteResponse>) => {
      const msg = event.data;
      if (msg.revision !== revisionRef.current) return; // Discard stale revision
      const nextMap = new Map<string, Point[]>();
      for (const r of msg.results) {
        nextMap.set(r.id, r.points);
      }
      routedMapRef.current = nextMap;
      setWorkerMs(msg.durationMs);
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // Render loop & FPS measurement
  useEffect(() => {
    let rafId = 0;
    let frames = 0;
    let lastFpsSample = performance.now();

    const frame = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const rect = container.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const stats = renderDocumentToCanvas(
            ctx,
            rect.width,
            rect.height,
            dpr,
            doc,
            viewport,
            isDark,
            routedMapRef.current
          );
          frames++;
          const now = performance.now();
          if (now - lastFpsSample >= 500) {
            setFps(Math.round((frames * 1000) / (now - lastFpsSample)));
            setTelemetry(stats);
            frames = 0;
            lastFpsSample = now;
          }
        }
      }
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [doc, viewport, isDark]);

  const handleLoadBenchmark = useCallback(() => {
    routedMapRef.current = new Map();
    const benchDoc = createStressBenchmarkDocument(2000, 3000);
    replaceDocument(benchDoc);
    setViewport({ offsetX: 24, offsetY: 24, zoom: 0.6 });
  }, [replaceDocument]);

  const handleRunWorkerRouting = useCallback(() => {
    const worker = workerRef.current;
    if (!worker) return;
    const page = doc.pages[0];
    if (!page) return;
    const shapes = page.layers[0].nodes.filter(
      (n): n is ShapeNode => n.kind === 'shape'
    );
    const obstacles: ObstacleRect[] = shapes.slice(0, 60).map((s) => ({
      id: s.id,
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
    }));
    const shapeById = new Map(shapes.map((s) => [s.id, s]));
    const routes: RouteRequestItem[] = page.layers[0].nodes
      .filter((n) => n.kind === 'connector')
      .slice(0, 40)
      .flatMap((c) => {
        if (c.kind !== 'connector' || c.from.kind !== 'port' || c.to.kind !== 'port') {
          return [];
        }
        const s1 = shapeById.get(c.from.shapeId);
        const s2 = shapeById.get(c.to.shapeId);
        if (!s1 || !s2) return [];
        return [
          {
            id: c.id,
            start: { x: s1.x + s1.w, y: s1.y + s1.h / 2 },
            end: { x: s2.x, y: s2.y + s2.h / 2 },
            excludeObstacleIds: [s1.id, s2.id],
          },
        ];
      });

    revisionRef.current += 1;
    worker.postMessage({
      revision: revisionRef.current,
      cellSize: 20,
      padding: 8,
      obstacles,
      routes,
    });
  }, [doc]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setViewport((prev) => {
      const nextZoom = Math.min(8, Math.max(0.1, prev.zoom * factor));
      const worldX = (cx - prev.offsetX) / prev.zoom;
      const worldY = (cy - prev.offsetY) / prev.zoom;
      return {
        zoom: nextZoom,
        offsetX: cx - worldX * nextZoom,
        offsetY: cy - worldY * nextZoom,
      };
    });
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 1 || e.button === 0) {
      isPanningRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPanningRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    setViewport((prev) => ({
      ...prev,
      offsetX: prev.offsetX + dx,
      offsetY: prev.offsetY + dy,
    }));
  }, []);

  const handlePointerUp = useCallback(() => {
    isPanningRef.current = false;
  }, []);

  const toggleLanguage = () => {
    void i18n.changeLanguage(i18n.language === 'id' ? 'en' : 'id');
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-app text-ink">
      {/* Title Bar (40px) */}
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-border bg-panel px-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-control bg-primary text-xs font-bold text-white">
            FF
          </div>
          <span className="text-sm font-semibold">{t('app.name')}</span>
          <span className="rounded-control bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
            {t('app.phase0Badge')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLanguage}
            className="flex h-7 items-center gap-1.5 rounded-control border border-border px-2 text-xs hover:bg-primary-soft"
          >
            <Globe className="h-3.5 w-3.5" />
            {i18n.language.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="flex h-7 items-center gap-1.5 rounded-control border border-border px-2 text-xs hover:bg-primary-soft"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {isDark ? t('toolbar.themeLight') : t('toolbar.themeDark')}
          </button>
        </div>
      </header>

      {/* Toolbar (44px) */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-panel px-3">
        <button
          type="button"
          onClick={handleLoadBenchmark}
          className="flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-xs font-medium text-white hover:opacity-90"
        >
          <Zap className="h-3.5 w-3.5" />
          {t('toolbar.runBenchmark')}
        </button>

        <button
          type="button"
          onClick={handleRunWorkerRouting}
          className="flex h-8 items-center gap-1.5 rounded-control border border-border px-3 text-xs font-medium hover:bg-primary-soft"
        >
          <GitBranch className="h-3.5 w-3.5 text-accent" />
          {t('toolbar.routeWorker')}
        </button>

        <div className="mx-1 h-5 w-px bg-border" />

        <button
          type="button"
          onClick={undo}
          disabled={history.past.length === 0}
          className="flex h-8 items-center gap-1 rounded-control px-2 text-xs hover:bg-primary-soft disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
          {t('toolbar.undo')}
        </button>
        <button
          type="button"
          onClick={redo}
          disabled={history.future.length === 0}
          className="flex h-8 items-center gap-1 rounded-control px-2 text-xs hover:bg-primary-soft disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" />
          {t('toolbar.redo')}
        </button>
      </div>

      {/* Main 3-pane Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* Left Panel (240px) */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-panel p-3 md:flex">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
            {t('panels.adrGate')}
          </h2>
          <ul className="space-y-1.5 text-xs">
            <li className="rounded-control border border-border p-2">
              <div className="font-medium">ADR-0001 · Tauri 2 Shell</div>
              <div className="text-muted">CSP ketat · offline-first</div>
            </li>
            <li className="rounded-control border border-border p-2">
              <div className="font-medium">ADR-0002 · Canvas 2D + IR</div>
              <div className="text-muted">Viewport culling + HiDPI</div>
            </li>
            <li className="rounded-control border border-border p-2">
              <div className="font-medium">ADR-0003 · Worker Router</div>
              <div className="text-muted">Two-tier + revision guard</div>
            </li>
            <li className="rounded-control border border-border p-2">
              <div className="font-medium">ADR-0004 · .ffd v1 & Immer</div>
              <div className="text-muted">Schema v1.0.0 · 200 Undo</div>
            </li>
          </ul>
        </aside>

        {/* Center Interactive Canvas */}
        <main ref={containerRef} className="relative min-w-0 flex-1 overflow-hidden bg-canvas">
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="h-full w-full cursor-grab active:cursor-grabbing"
          />
        </main>

        {/* Right Telemetry Inspector (280px) */}
        <aside className="hidden w-70 shrink-0 flex-col border-l border-border bg-panel p-3 lg:flex" style={{ width: 280 }}>
          <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <Activity className="h-3.5 w-3.5 text-primary" />
            {t('panels.telemetry')}
          </div>
          <dl className="grid grid-cols-2 gap-2 font-mono text-xs">
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.fps')}</dt>
              <dd className="mt-0.5 text-base font-semibold text-success">{fps}</dd>
            </div>
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.frameTime')}</dt>
              <dd className="mt-0.5 text-base font-semibold">
                {telemetry.frameTimeMs.toFixed(2)} ms
              </dd>
            </div>
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.totalShapes')}</dt>
              <dd className="mt-0.5 text-sm font-semibold">{telemetry.totalShapes}</dd>
            </div>
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.totalConnectors')}</dt>
              <dd className="mt-0.5 text-sm font-semibold">{telemetry.totalConnectors}</dd>
            </div>
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.visibleNodes')}</dt>
              <dd className="mt-0.5 text-sm font-semibold">
                {telemetry.visibleShapes}s / {telemetry.visibleConnectors}c
              </dd>
            </div>
            <div className="rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.workerRouteMs')}</dt>
              <dd className="mt-0.5 text-sm font-semibold">
                {workerMs === null ? '—' : `${workerMs.toFixed(1)} ms`}
              </dd>
            </div>
            <div className="col-span-2 rounded-control border border-border p-2">
              <dt className="font-sans text-muted">{t('metrics.historyDepth')}</dt>
              <dd className="mt-0.5 text-sm font-semibold">
                {history.past.length} / {history.maxSteps}
              </dd>
            </div>
          </dl>
        </aside>
      </div>

      {/* Status Bar (32px) */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-border bg-panel px-3 text-xs text-muted">
        <span>{t('status.hintPanZoom')}</span>
        <div className="flex items-center gap-3 font-mono">
          <span>
            {t('status.zoom')}: {Math.round(viewport.zoom * 100)}%
          </span>
        </div>
      </footer>
    </div>
  );
};
