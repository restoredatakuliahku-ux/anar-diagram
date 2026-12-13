import { create } from 'zustand';
import {
  createBlankDocument,
  type AssetEntry,
  type DiagramNode,
  type FlowForgeDocument,
} from '@/core/model/types';
import {
  executeCommand,
  redoHistory,
  undoHistory,
  type DocumentCommand,
  type HistoryState,
} from '@/core/commands/command';
import { deduplicateDocumentNodes } from '@/core/model/sceneHelpers';

export interface DocumentStoreState {
  document: FlowForgeDocument;
  history: HistoryState;
  dirty: boolean;
  dispatch: (command: DocumentCommand) => void;
  undo: () => void;
  redo: () => void;
  replaceDocument: (doc: FlowForgeDocument) => void;
  setDocumentTitleSilent: (title: string) => void;
  markClean: () => void;
}

const DEFAULT_MAX_HISTORY = 200;

export const useDocumentStore = create<DocumentStoreState>((set) => ({
  document: createBlankDocument('Untitled Diagram'),
  history: { past: [], future: [], maxSteps: DEFAULT_MAX_HISTORY },
  dirty: false,

  dispatch: (command) =>
    set((state) => {
      const result = executeCommand(state.document, state.history, command);
      return {
        document: result.document,
        history: result.history,
        dirty: true,
      };
    }),

  undo: () =>
    set((state) => {
      const result = undoHistory(state.document, state.history);
      return {
        document: result.document,
        history: result.history,
        dirty: true,
      };
    }),

  redo: () =>
    set((state) => {
      const result = redoHistory(state.document, state.history);
      return {
        document: result.document,
        history: result.history,
        dirty: true,
      };
    }),

  replaceDocument: (doc) =>
    set({
      document: deduplicateDocumentNodes(doc),
      history: { past: [], future: [], maxSteps: DEFAULT_MAX_HISTORY },
      dirty: false,
    }),

  setDocumentTitleSilent: (title) =>
    set((state) => {
      const trimmed = title.trim();
      if (!trimmed || state.document.title === trimmed) return state;
      return {
        document: {
          ...state.document,
          title: trimmed,
        },
      };
    }),

  markClean: () => set({ dirty: false }),
}));

export function createAddNodesCommand(nodes: DiagramNode[], label = 'Add nodes'): DocumentCommand {
  return {
    type: 'nodes.add',
    label,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers[0];
      if (!layer) return;
      const existingIds = new Set<string>();
      for (const l of page.layers) {
        for (const n of l.nodes) existingIds.add(n.id);
      }
      for (const node of nodes) {
        if (existingIds.has(node.id)) continue;
        existingIds.add(node.id);
        layer.nodes.push(node);
      }
    },
  };
}

export function createAddNodesWithAssetsCommand(
  nodes: DiagramNode[],
  assets: AssetEntry[],
  label = 'Import asset'
): DocumentCommand {
  return {
    type: 'nodes.addWithAssets',
    label,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      const layer = page?.layers[0];
      if (!layer || layer.locked) return;
      for (const asset of assets) {
        draft.assets[asset.hash] = asset;
      }
      const existingIds = new Set<string>();
      for (const l of page.layers) {
        for (const n of l.nodes) existingIds.add(n.id);
      }
      for (const node of nodes) {
        if (existingIds.has(node.id)) continue;
        existingIds.add(node.id);
        layer.nodes.push(node);
      }
    },
  };
}

export function createMoveShapeCommand(
  shapeId: string,
  dx: number,
  dy: number,
  coalesceKey?: string
): DocumentCommand {
  return {
    type: 'shape.move',
    label: 'Move shape',
    coalesceKey,
    apply(draft) {
      const page =
        draft.pages.find((p) => p.id === draft.activePageId) ?? draft.pages[0];
      if (!page) return;
      for (const layer of page.layers) {
        const node = layer.nodes.find((n) => n.id === shapeId);
        if (node && (node.kind === 'shape' || node.kind === 'container')) {
          node.x += dx;
          node.y += dy;
          return;
        }
      }
    },
  };
}
