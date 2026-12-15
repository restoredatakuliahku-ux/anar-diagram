import type { ContainerNode } from '@/core/model/types';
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

export const SWIMLANE_TINTS = [
  'rgba(79, 70, 229, 0.04)',
  'rgba(14, 165, 233, 0.04)',
  'rgba(16, 185, 129, 0.04)',
  'rgba(245, 158, 11, 0.04)',
];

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
  const sum = data.lanes.reduce((acc, l) => acc + Math.max(64, l.size), 0);
  if (data.orientation === 'horizontal') {
    return { w: Math.max(360, currentW), h: Math.max(120, sum + 28) };
  }
  return { w: Math.max(180, sum), h: Math.max(280, currentH) };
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
