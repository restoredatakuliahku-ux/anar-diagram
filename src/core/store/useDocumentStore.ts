import { create } from 'zustand';
import {
  createBlankDocument,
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

export interface DocumentStoreState {
  document: FlowForgeDocument;
  history: HistoryState;
  dirty: boolean;
  dispatch: (command: DocumentCommand) => void;
  undo: () => void;
  redo: () => void;
  replaceDocument: (doc: FlowForgeDocument) => void;
}

const DEFAULT_MAX_HISTORY = 200;

export const useDocumentStore = create<DocumentStoreState>((set) => ({
  document: createBlankDocument('FlowForge PoC'),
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
      document: doc,
      history: { past: [], future: [], maxSteps: DEFAULT_MAX_HISTORY },
      dirty: false,
    }),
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
      layer.nodes.push(...nodes);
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
