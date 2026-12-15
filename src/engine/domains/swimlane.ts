import type { ContainerNode, Point } from '@/core/model/types';
import type { DocumentCommand } from '@/core/commands/command';

export interface SwimlaneLane {
  id: string;
  title: string;
  size: number;
  tint?: string;
}

export interface SwimlaneData {
  domain: 'swimlane';
  orientation: 'horizontal' | 'vertical';
  headerSize: number;
  lanes: SwimlaneLane[];
}

export interface SwimlaneLaneBounds {
  laneIndex: number;
  lane: SwimlaneLane;
  start: number;
  end: number;
  size: number;
}

export const SWIMLANE_TINTS = [
  'rgba(79, 70, 229, 0.04)',
  'rgba(14, 165, 233, 0.04)',
  'rgba(16, 185, 129, 0.04)',
  'rgba(245, 158, 11, 0.04)',
];

const HORIZONTAL_TITLE_BAR_H = 28;

export function createDefaultSwimlaneData(
  orientation: 'horizontal' | 'vertical' = 'horizontal'
): SwimlaneData {
  const laneSize = orientation === 'vertical' ? 160 : 120;
  return {
    domain: 'swimlane',
    orientation,
    headerSize: 32,
    lanes: [
      { id: 'lane-1', title: 'Pelanggan', size: laneSize, tint: SWIMLANE_TINTS[0] },
      { id: 'lane-2', title: 'Operasional', size: laneSize, tint: SWIMLANE_TINTS[1] },
      { id: 'lane-3', title: 'Sistem', size: laneSize, tint: SWIMLANE_TINTS[2] },
    ],
  };
}

export function getSwimlaneData(container: ContainerNode): SwimlaneData | null {
  if (container.containerType !== 'swimlane') return null;
  const d = container.data as Partial<SwimlaneData> | undefined;
  if (d && d.domain === 'swimlane' && Array.isArray(d.lanes)) {
    return d as SwimlaneData;
  }
  return createDefaultSwimlaneData('horizontal');
}

export function computeSwimlaneDimensions(
  data: SwimlaneData,
  currentW: number,
  currentH: number
): { w: number; h: number } {
  const minLane = data.orientation === 'horizontal' ? 64 : 80;
  const sum = data.lanes.reduce((acc, l) => acc + Math.max(minLane, l.size), 0);
  if (data.orientation === 'horizontal') {
    return { w: Math.max(360, currentW), h: Math.max(120, sum + HORIZONTAL_TITLE_BAR_H) };
  }
  return { w: Math.max(180, sum), h: Math.max(280, currentH) };
}

/**
 * Resolves exact lane sizes that fill the container cleanly along its lane axis
 * with zero bottom/right gap and zero border overflow.
 */
export function resolveRenderedSwimlaneSizes(
  container: Pick<ContainerNode, 'w' | 'h'>,
  data: SwimlaneData
): number[] {
  const count = data.lanes.length;
  if (count === 0) return [];
  const isHoriz = data.orientation === 'horizontal';
  const minLane = isHoriz ? 64 : 80;
  const raw = data.lanes.map((l) => Math.max(minLane, l.size));
  const rawSum = raw.reduce((acc, s) => acc + s, 0);
  const avail = isHoriz
    ? Math.max(count * minLane, Math.round(container.h - HORIZONTAL_TITLE_BAR_H))
    : Math.max(count * minLane, Math.round(container.w));

  if (Math.abs(rawSum - avail) < 0.5) {
    return raw;
  }

  const scale = rawSum > 0 ? avail / rawSum : 1;
  const scaled = raw.map((r) => Math.max(minLane, Math.round(r * scale)));
  let diff = avail - scaled.reduce((acc, s) => acc + s, 0);
  // Distribute any rounding delta cleanly across lanes without violating minLane
  for (let i = count - 1; i >= 0 && diff !== 0; i--) {
    if (diff > 0) {
      scaled[i] += diff;
      diff = 0;
    } else {
      const shrinkable = scaled[i] - minLane;
      if (shrinkable > 0) {
        const take = Math.min(shrinkable, -diff);
        scaled[i] -= take;
        diff += take;
      }
    }
  }
  return scaled;
}

/**
 * Synchronizes `data.lanes[i].size` proportionally whenever the Swimlane container is resized
 * via corner handles or Inspector W/H inputs, eliminating empty bottom/right gaps.
 */
export function syncSwimlaneLanesToContainerSize(
  data: SwimlaneData,
  targetW: number,
  targetH: number
): { data: SwimlaneData; w: number; h: number } {
  const count = data.lanes.length;
  if (count === 0) return { data, w: targetW, h: targetH };
  const isHoriz = data.orientation === 'horizontal';
  const minLane = isHoriz ? 64 : 80;
  const finalW = isHoriz ? Math.max(240, Math.round(targetW)) : Math.max(count * minLane, Math.round(targetW));
  const finalH = isHoriz
    ? Math.max(count * minLane + HORIZONTAL_TITLE_BAR_H, Math.round(targetH))
    : Math.max(160, Math.round(targetH));

  const sizes = resolveRenderedSwimlaneSizes({ w: finalW, h: finalH }, data);
  const nextLanes = data.lanes.map((lane, i) => ({
    ...lane,
    size: sizes[i] ?? lane.size,
  }));
  return {
    data: { ...data, lanes: nextLanes },
    w: finalW,
    h: finalH,
  };
}

/**
 * Computes world-coordinate intervals along the lane axis (`y` for horizontal, `x` for vertical).
 */
export function getSwimlaneLaneBounds(
  container: Pick<ContainerNode, 'x' | 'y' | 'w' | 'h'>,
  data: SwimlaneData
): SwimlaneLaneBounds[] {
  const isHoriz = data.orientation === 'horizontal';
  const sizes = resolveRenderedSwimlaneSizes(container, data);
  let cursor = isHoriz ? container.y + HORIZONTAL_TITLE_BAR_H : container.x;
  return data.lanes.map((lane, laneIndex) => {
    const size = sizes[laneIndex] ?? Math.max(isHoriz ? 64 : 80, lane.size);
    const start = cursor;
    const end = cursor + size;
    cursor = end;
    return { laneIndex, lane, start, end, size };
  });
}

/**
 * Hit-tests which lane of a Swimlane container encloses `worldPt`.
 */
export function hitTestSwimlaneLane(
  container: ContainerNode,
  worldPt: Point
): { laneIndex: number; lane: SwimlaneLane; orientation: 'horizontal' | 'vertical' } | null {
  const data = getSwimlaneData(container);
  if (!data || data.lanes.length === 0) return null;
  if (
    worldPt.x < container.x ||
    worldPt.x > container.x + container.w ||
    worldPt.y < container.y ||
    worldPt.y > container.y + container.h
  ) {
    return null;
  }

  const bounds = getSwimlaneLaneBounds(container, data);
  const coord = data.orientation === 'horizontal' ? worldPt.y : worldPt.x;
  for (const b of bounds) {
    if (coord >= b.start && coord <= b.end) {
      return { laneIndex: b.laneIndex, lane: b.lane, orientation: data.orientation };
    }
  }
  // Clicking the top title bar of a horizontal swimlane resolves gracefully to the first lane
  return { laneIndex: 0, lane: data.lanes[0], orientation: data.orientation };
}

function findLaneIndexForCoord(bounds: SwimlaneLaneBounds[], coord: number): number {
  if (bounds.length === 0) return -1;
  if (coord < bounds[0].start) return 0;
  for (const b of bounds) {
    if (coord >= b.start && coord <= b.end) return b.laneIndex;
  }
  return bounds.length - 1;
}

export function createUpdateSwimlaneCommand(
  containerId: string,
  nextData: SwimlaneData
): DocumentCommand {
  const copy = structuredClone(nextData);
  return {
    type: 'swimlane.update',
    label: 'Update Swimlane',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const l of page.layers) {
        if (l.locked) continue;
        const node = l.nodes.find((n) => n.id === containerId);
        if (node && node.kind === 'container' && !node.locked) {
          node.data = copy as unknown as Record<string, unknown>;
          const dims = computeSwimlaneDimensions(copy, node.w, node.h);
          node.w = dims.w;
          node.h = dims.h;
          return;
        }
      }
    },
  };
}

/**
 * Inserts a new lane before or after `targetIndex` and shifts shapes in subsequent lanes
 * so existing diagram items stay cleanly inside their original lanes.
 */
export function createInsertSwimlaneLaneCommand(
  containerId: string,
  targetIndex: number,
  position: 'before' | 'after',
  laneTitle?: string
): DocumentCommand {
  const newLaneId = `lane-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    type: `swimlane.insert.${position}`,
    label: position === 'before' ? 'Tambah lane sebelumnya' : 'Tambah lane sesudahnya',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      let container: ContainerNode | undefined;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const found = layer.nodes.find((n) => n.id === containerId);
        if (found && found.kind === 'container' && !found.locked) {
          container = found;
          break;
        }
      }
      if (!container) return;
      const prevData = getSwimlaneData(container);
      if (!prevData) return;

      const clampedTarget = Math.max(0, Math.min(prevData.lanes.length - 1, targetIndex));
      const insertAt = position === 'before' ? clampedTarget : clampedTarget + 1;
      const defaultSize = prevData.lanes[clampedTarget]?.size ?? (prevData.orientation === 'vertical' ? 160 : 120);
      const newLane: SwimlaneLane = {
        id: newLaneId,
        title: laneTitle || `Lane ${prevData.lanes.length + 1}`,
        size: defaultSize,
        tint: SWIMLANE_TINTS[prevData.lanes.length % SWIMLANE_TINTS.length],
      };

      const oldBounds = getSwimlaneLaneBounds(container, prevData);
      const shiftThreshold =
        insertAt < oldBounds.length
          ? oldBounds[insertAt].start
          : oldBounds.length > 0
            ? oldBounds[oldBounds.length - 1].end
            : prevData.orientation === 'horizontal'
              ? container.y + HORIZONTAL_TITLE_BAR_H
              : container.x;

      const nextLanes = [...prevData.lanes];
      nextLanes.splice(insertAt, 0, newLane);
      const nextData: SwimlaneData = { ...prevData, lanes: nextLanes };

      container.data = nextData as unknown as Record<string, unknown>;
      const dims = computeSwimlaneDimensions(nextData, container.w, container.h);
      container.w = dims.w;
      container.h = dims.h;

      // Shift shapes inside this swimlane whose center sits at/after the insertion boundary
      const delta = Math.max(prevData.orientation === 'horizontal' ? 64 : 80, newLane.size);
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'shape' || node.locked) continue;
          const cx = node.x + node.w / 2;
          const cy = node.y + node.h / 2;
          const inside =
            node.parentId === container.id ||
            (cx >= container.x &&
              cx <= container.x + container.w &&
              cy >= container.y &&
              cy <= container.y + container.h);
          if (!inside) continue;

          if (prevData.orientation === 'horizontal') {
            if (cy >= shiftThreshold) node.y += delta;
          } else {
            if (cx >= shiftThreshold) node.x += delta;
          }
        }
      }
    },
  };
}

/**
 * Reorders Swimlane lanes from `fromIndex` to `toIndex` and moves all shapes inside
 * each lane rigidly along with their lane!
 */
export function createReorderSwimlaneLanesCommand(
  containerId: string,
  fromIndex: number,
  toIndex: number
): DocumentCommand {
  return {
    type: 'swimlane.reorder',
    label: 'Ubah urutan lane Swimlane',
    apply(draft) {
      if (fromIndex === toIndex) return;
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      let container: ContainerNode | undefined;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const found = layer.nodes.find((n) => n.id === containerId);
        if (found && found.kind === 'container' && !found.locked) {
          container = found;
          break;
        }
      }
      if (!container) return;
      const prevData = getSwimlaneData(container);
      if (!prevData || prevData.lanes.length < 2) return;
      if (
        fromIndex < 0 ||
        fromIndex >= prevData.lanes.length ||
        toIndex < 0 ||
        toIndex >= prevData.lanes.length
      ) {
        return;
      }

      const oldBounds = getSwimlaneLaneBounds(container, prevData);
      const nextLanes = [...prevData.lanes];
      const [moved] = nextLanes.splice(fromIndex, 1);
      nextLanes.splice(toIndex, 0, moved);
      const nextData: SwimlaneData = { ...prevData, lanes: nextLanes };
      const newBounds = getSwimlaneLaneBounds(container, nextData);

      // Map laneId -> delta along swimlane axis
      const oldStartById = new Map(oldBounds.map((b) => [b.lane.id, b.start]));
      const deltaByLaneId = new Map<string, number>();
      for (const nb of newBounds) {
        const oldStart = oldStartById.get(nb.lane.id);
        if (oldStart !== undefined) {
          deltaByLaneId.set(nb.lane.id, nb.start - oldStart);
        }
      }

      container.data = nextData as unknown as Record<string, unknown>;
      const dims = computeSwimlaneDimensions(nextData, container.w, container.h);
      container.w = dims.w;
      container.h = dims.h;

      // Move shapes inside each lane by that lane's exact displacement
      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'shape' || node.locked) continue;
          const cx = node.x + node.w / 2;
          const cy = node.y + node.h / 2;
          const inside =
            node.parentId === container.id ||
            (cx >= container.x &&
              cx <= container.x + container.w &&
              cy >= container.y &&
              cy <= container.y + container.h);
          if (!inside) continue;

          const coord = prevData.orientation === 'horizontal' ? cy : cx;
          const oldIdx = findLaneIndexForCoord(oldBounds, coord);
          if (oldIdx < 0) continue;
          const laneId = oldBounds[oldIdx].lane.id;
          const delta = deltaByLaneId.get(laneId) ?? 0;
          if (Math.abs(delta) < 1e-6) continue;

          if (prevData.orientation === 'horizontal') node.y += delta;
          else node.x += delta;
        }
      }
    },
  };
}

/**
 * Deletes a lane at `laneIndex` (preserving at least 1 lane) and pulls subsequent lanes' shapes back cleanly.
 */
export function createDeleteSwimlaneLaneCommand(
  containerId: string,
  laneIndex: number
): DocumentCommand {
  return {
    type: 'swimlane.deleteLane',
    label: 'Hapus lane Swimlane',
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;

      let container: ContainerNode | undefined;
      for (const layer of page.layers) {
        if (layer.locked) continue;
        const found = layer.nodes.find((n) => n.id === containerId);
        if (found && found.kind === 'container' && !found.locked) {
          container = found;
          break;
        }
      }
      if (!container) return;
      const prevData = getSwimlaneData(container);
      if (!prevData || prevData.lanes.length <= 1) return;
      if (laneIndex < 0 || laneIndex >= prevData.lanes.length) return;

      const oldBounds = getSwimlaneLaneBounds(container, prevData);
      const removed = oldBounds[laneIndex];

      const nextLanes = prevData.lanes.filter((_, i) => i !== laneIndex);
      const nextData: SwimlaneData = { ...prevData, lanes: nextLanes };
      container.data = nextData as unknown as Record<string, unknown>;
      const dims = computeSwimlaneDimensions(nextData, container.w, container.h);
      container.w = dims.w;
      container.h = dims.h;

      for (const layer of page.layers) {
        if (layer.locked) continue;
        for (const node of layer.nodes) {
          if (node.kind !== 'shape' || node.locked) continue;
          const cx = node.x + node.w / 2;
          const cy = node.y + node.h / 2;
          const inside =
            node.parentId === container.id ||
            (cx >= container.x &&
              cx <= container.x + container.w &&
              cy >= container.y &&
              cy <= container.y + container.h);
          if (!inside) continue;

          if (prevData.orientation === 'horizontal') {
            if (cy >= removed.end) node.y -= removed.size;
          } else {
            if (cx >= removed.end) node.x -= removed.size;
          }
        }
      }
    },
  };
}
