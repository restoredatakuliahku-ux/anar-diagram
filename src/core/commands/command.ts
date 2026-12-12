import {
  applyPatches,
  enablePatches,
  produceWithPatches,
  type Draft,
  type Patch,
} from 'immer';
import type { FlowForgeDocument } from '@/core/model/types';

enablePatches();

export interface FastCommandResult {
  document: FlowForgeDocument;
  patches: Patch[];
  inversePatches: Patch[];
}

export interface DocumentCommand {
  readonly type: string;
  readonly label: string;
  /** Optional key used to coalesce consecutive mutations (e.g., drag move) into one undo entry */
  readonly coalesceKey?: string;
  apply(draft: Draft<FlowForgeDocument>, baseDoc: FlowForgeDocument): void;
  /**
   * Optional O(K) structural-sharing fast path for high-frequency geometric commands
   * (e.g., dragging 50 shapes in a 5,000-node diagram at 60 FPS).
   */
  executeFast?(baseDoc: FlowForgeDocument, nowIso: string): FastCommandResult | null;
}

export interface HistoryEntry {
  type: string;
  label: string;
  coalesceKey?: string;
  patches: Patch[];
  inversePatches: Patch[];
  timestamp: number;
}

export interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  maxSteps: number;
}

/**
 * Structural-sharing fast patch applier for pure 'replace' patch batches.
 * Clones each touched ancestor container at most once in O(touched_paths) instead of O(N).
 */
function applyDocumentPatches(
  doc: FlowForgeDocument,
  patches: Patch[]
): FlowForgeDocument {
  if (patches.length === 0) return doc;

  const allReplace = patches.every((p) => p.op === 'replace' && p.path.length > 0);
  if (!allReplace) {
    return applyPatches(doc, patches);
  }

  const clonedMap = new Map<object, unknown>();
  const ensureClone = (obj: unknown): Record<string | number, unknown> => {
    if (clonedMap.has(obj as object)) {
      return clonedMap.get(obj as object) as Record<string | number, unknown>;
    }
    const copy = Array.isArray(obj) ? obj.slice() : { ...(obj as Record<string, unknown>) };
    clonedMap.set(obj as object, copy);
    return copy as Record<string | number, unknown>;
  };

  const rootCopy = ensureClone(doc);

  for (let i = 0; i < patches.length; i++) {
    const { path, value } = patches[i];
    let currOriginal: unknown = doc;
    let currCopy: Record<string | number, unknown> = rootCopy;

    for (let depth = 0; depth < path.length - 1; depth++) {
      const seg = path[depth];
      const nextOriginal = (currOriginal as Record<string | number, unknown>)[seg];
      const nextCopy = ensureClone(nextOriginal);
      currCopy[seg] = nextCopy;
      currOriginal = nextOriginal;
      currCopy = nextCopy;
    }

    currCopy[path[path.length - 1]] = value;
  }

  return rootCopy as unknown as FlowForgeDocument;
}

export function executeCommand(
  doc: FlowForgeDocument,
  history: HistoryState,
  command: DocumentCommand,
  now = Date.now()
): { document: FlowForgeDocument; history: HistoryState } {
  const nowIso = new Date(now).toISOString();
  let nextDoc: FlowForgeDocument;
  let patches: Patch[];
  let inversePatches: Patch[];

  const fastResult = command.executeFast?.(doc, nowIso) ?? null;
  if (fastResult) {
    nextDoc = fastResult.document;
    patches = fastResult.patches;
    inversePatches = fastResult.inversePatches;
  } else {
    const [produced, p, inv] = produceWithPatches(doc, (draft) => {
      command.apply(draft, doc);
      draft.meta.updatedAt = nowIso;
    });
    nextDoc = produced;
    patches = p;
    inversePatches = inv;
  }

  if (patches.length === 0) {
    return { document: doc, history };
  }

  const past = [...history.past];
  const last = past[past.length - 1];

  if (
    command.coalesceKey &&
    last &&
    last.coalesceKey === command.coalesceKey &&
    now - last.timestamp < 500
  ) {
    past[past.length - 1] = {
      ...last,
      patches: [...last.patches, ...patches],
      inversePatches: [...inversePatches, ...last.inversePatches],
      timestamp: now,
    };
  } else {
    past.push({
      type: command.type,
      label: command.label,
      coalesceKey: command.coalesceKey,
      patches,
      inversePatches,
      timestamp: now,
    });
    if (past.length > history.maxSteps) {
      past.splice(0, past.length - history.maxSteps);
    }
  }

  return {
    document: nextDoc,
    history: {
      past,
      future: [],
      maxSteps: history.maxSteps,
    },
  };
}

export function undoHistory(
  doc: FlowForgeDocument,
  history: HistoryState
): { document: FlowForgeDocument; history: HistoryState } {
  if (history.past.length === 0) {
    return { document: doc, history };
  }
  const past = [...history.past];
  const entry = past.pop()!;
  const prevDoc = applyDocumentPatches(doc, entry.inversePatches);
  return {
    document: prevDoc,
    history: {
      past,
      future: [entry, ...history.future],
      maxSteps: history.maxSteps,
    },
  };
}

export function redoHistory(
  doc: FlowForgeDocument,
  history: HistoryState
): { document: FlowForgeDocument; history: HistoryState } {
  if (history.future.length === 0) {
    return { document: doc, history };
  }
  const [entry, ...restFuture] = history.future;
  const nextDoc = applyDocumentPatches(doc, entry.patches);
  return {
    document: nextDoc,
    history: {
      past: [...history.past, entry],
      future: restFuture,
      maxSteps: history.maxSteps,
    },
  };
}
