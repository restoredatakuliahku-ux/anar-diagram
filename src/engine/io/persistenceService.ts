import type { FlowForgeDocument } from '@/core/model/types';
import { migrateDocumentSchema } from '@/engine/io/ffdCodec';

export interface AutosaveEntry {
  docId: string;
  title: string;
  payloadJson: string;
  savedAt: string;
}

export interface VersionSnapshotEntry {
  id: string;
  docId: string;
  label: string;
  payloadJson: string;
  createdAt: string;
}

export interface RecentFileEntry {
  path: string;
  title: string;
  pinned: boolean;
  lastOpenedAt: string;
  /** Optional inline payload for web-mode recent reopen */
  payloadJson?: string;
}

const KEY_AUTOSAVE = 'flowforge:autosave:v1';
const KEY_SNAPSHOTS = 'flowforge:snapshots:v1';
const KEY_RECENTS = 'flowforge:recents:v1';

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in restricted web contexts
  }
}

export async function saveAutosaveSession(doc: FlowForgeDocument): Promise<AutosaveEntry> {
  const entry: AutosaveEntry = {
    docId: doc.id,
    title: doc.title,
    payloadJson: JSON.stringify(doc),
    savedAt: new Date().toISOString(),
  };

  if (isTauriRuntime()) {
    await tauriInvoke('upsert_autosave', {
      docId: entry.docId,
      title: entry.title,
      payloadJson: entry.payloadJson,
      savedAt: entry.savedAt,
    });
    return entry;
  }

  writeStorageJson(KEY_AUTOSAVE, entry);
  return entry;
}

export async function loadAutosaveSession(): Promise<AutosaveEntry | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<AutosaveEntry | null>('load_latest_autosave');
  }
  return readStorageJson<AutosaveEntry | null>(KEY_AUTOSAVE, null);
}

export async function clearAutosaveSession(docId: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('clear_autosave', { docId });
    return;
  }
  try {
    localStorage.removeItem(KEY_AUTOSAVE);
  } catch {
    // ignore
  }
}

export function parseDocumentFromJson(payloadJson: string): FlowForgeDocument {
  return migrateDocumentSchema(JSON.parse(payloadJson));
}

export async function saveVersionSnapshot(
  doc: FlowForgeDocument,
  label: string
): Promise<VersionSnapshotEntry> {
  const createdAt = new Date().toISOString();
  const payloadJson = JSON.stringify(doc);

  if (isTauriRuntime()) {
    const id = await tauriInvoke<number>('save_version_snapshot', {
      docId: doc.id,
      label,
      payloadJson,
      createdAt,
    });
    return { id: String(id), docId: doc.id, label, payloadJson, createdAt };
  }

  const all = readStorageJson<VersionSnapshotEntry[]>(KEY_SNAPSHOTS, []);
  const entry: VersionSnapshotEntry = {
    id: `snap-${Date.now().toString(36)}`,
    docId: doc.id,
    label,
    payloadJson,
    createdAt,
  };
  const next = [entry, ...all].slice(0, 50);
  writeStorageJson(KEY_SNAPSHOTS, next);
  return entry;
}

export async function listVersionSnapshots(docId: string): Promise<VersionSnapshotEntry[]> {
  if (isTauriRuntime()) {
    const rows = await tauriInvoke<Array<Omit<VersionSnapshotEntry, 'id'> & { id: number }>>(
      'list_version_snapshots',
      { docId }
    );
    return rows.map((r) => ({ ...r, id: String(r.id) }));
  }
  const all = readStorageJson<VersionSnapshotEntry[]>(KEY_SNAPSHOTS, []);
  return all.filter((s) => s.docId === docId);
}

export async function upsertRecentFile(
  path: string,
  title: string,
  payloadJson?: string
): Promise<void> {
  const lastOpenedAt = new Date().toISOString();
  if (isTauriRuntime()) {
    await tauriInvoke('upsert_recent_file', { path, title, lastOpenedAt });
    return;
  }

  const all = readStorageJson<RecentFileEntry[]>(KEY_RECENTS, []);
  const existing = all.find((r) => r.path === path);
  const filtered = all.filter((r) => r.path !== path);
  const next: RecentFileEntry[] = [
    {
      path,
      title,
      pinned: existing?.pinned ?? false,
      lastOpenedAt,
      payloadJson: payloadJson ?? existing?.payloadJson,
    },
    ...filtered,
  ].slice(0, 20);
  writeStorageJson(KEY_RECENTS, next);
}

export async function listRecentFiles(): Promise<RecentFileEntry[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<RecentFileEntry[]>('list_recent_files');
  }
  const all = readStorageJson<RecentFileEntry[]>(KEY_RECENTS, []);
  return [...all].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastOpenedAt.localeCompare(a.lastOpenedAt);
  });
}

export async function togglePinRecentFile(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('toggle_pin_recent_file', { path });
    return;
  }
  const all = readStorageJson<RecentFileEntry[]>(KEY_RECENTS, []);
  const next = all.map((r) => (r.path === path ? { ...r, pinned: !r.pinned } : r));
  writeStorageJson(KEY_RECENTS, next);
}

export function downloadBytes(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string
): void {
  const part: BlobPart =
    typeof bytes === 'string'
      ? bytes
      : new Uint8Array(bytes);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
