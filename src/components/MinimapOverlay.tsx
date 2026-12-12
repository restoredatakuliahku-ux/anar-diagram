import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { FlattenedScene } from '@/core/model/sceneHelpers';
import type { Rect } from '@/core/model/types';
import { getShapeAABB, mergeRects, type ViewportTransform } from '@/engine/geometry/geometry';

export interface MinimapOverlayProps {
  scene: FlattenedScene;
  viewport: ViewportTransform;
  stageSize: { width: number; height: number };
  isDark: boolean;
  onPanToWorld: (worldX: number, worldY: number) => void;
}

const MAP_W = 168;
const MAP_H = 112;
const PAD = 8;

export const MinimapOverlay: React.FC<MinimapOverlayProps> = ({
  scene,
  viewport,
  stageSize,
  isDark,
  onPanToWorld,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const worldBounds = useMemo<Rect>(() => {
    const rects: Rect[] = [];
    if (scene.page) {
      rects.push({ x: 0, y: 0, w: scene.page.size.width, h: scene.page.size.height });
    }
    for (let i = 0; i < scene.shapes.length; i++) {
      rects.push(getShapeAABB(scene.shapes[i]));
    }
    const merged = mergeRects(rects) ?? { x: 0, y: 0, w: 1200, h: 800 };
    return {
      x: merged.x - 80,
      y: merged.y - 80,
      w: Math.max(400, merged.w + 160),
      h: Math.max(300, merged.h + 160),
    };
  }, [scene]);

  const scale = useMemo(
    () =>
      Math.min(
        (MAP_W - PAD * 2) / worldBounds.w,
        (MAP_H - PAD * 2) / worldBounds.h
      ),
    [worldBounds]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = MAP_W * dpr;
    canvas.height = MAP_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = isDark ? '#1C1F24' : '#FFFFFF';
    ctx.fillRect(0, 0, MAP_W, MAP_H);

    const toMapX = (wx: number) => PAD + (wx - worldBounds.x) * scale;
    const toMapY = (wy: number) => PAD + (wy - worldBounds.y) * scale;

    // Page rect
    if (scene.page) {
      ctx.fillStyle = isDark ? '#14161A' : '#F8FAFC';
      ctx.strokeStyle = isDark ? '#2B2F36' : '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.fillRect(
        toMapX(0),
        toMapY(0),
        scene.page.size.width * scale,
        scene.page.size.height * scale
      );
      ctx.strokeRect(
        toMapX(0),
        toMapY(0),
        scene.page.size.width * scale,
        scene.page.size.height * scale
      );
    }

    // Shapes
    for (let i = 0; i < scene.shapes.length; i++) {
      const s = scene.shapes[i];
      ctx.fillStyle = s.style.stroke ?? '#4F46E5';
      ctx.fillRect(
        toMapX(s.x),
        toMapY(s.y),
        Math.max(1.5, s.w * scale),
        Math.max(1.5, s.h * scale)
      );
    }

    // Current viewport box
    const vx = -viewport.offsetX / viewport.zoom;
    const vy = -viewport.offsetY / viewport.zoom;
    const vw = stageSize.width / viewport.zoom;
    const vh = stageSize.height / viewport.zoom;

    ctx.fillStyle = isDark ? 'rgba(124,131,255,0.16)' : 'rgba(79,70,229,0.12)';
    ctx.strokeStyle = isDark ? '#7C83FF' : '#4F46E5';
    ctx.lineWidth = 1.25;
    ctx.fillRect(toMapX(vx), toMapY(vy), vw * scale, vh * scale);
    ctx.strokeRect(toMapX(vx), toMapY(vy), vw * scale, vh * scale);
    ctx.restore();
  }, [scene, viewport, stageSize, isDark, worldBounds, scale]);

  const jumpFromPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = worldBounds.x + (mx - PAD) / scale;
      const wy = worldBounds.y + (my - PAD) / scale;
      onPanToWorld(wx, wy);
    },
    [worldBounds, scale, onPanToWorld]
  );

  return (
    <div className="pointer-events-auto absolute bottom-3 right-3 overflow-hidden rounded-card border border-border bg-panel shadow-floating">
      <canvas
        ref={canvasRef}
        style={{ width: MAP_W, height: MAP_H }}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          jumpFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) jumpFromPointer(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        className="block cursor-crosshair"
      />
    </div>
  );
};
