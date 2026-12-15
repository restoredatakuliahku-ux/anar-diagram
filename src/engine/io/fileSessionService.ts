/**
 * Native desktop-like File Session Service (Word / Visio style Save, Save As & Open).
 *
 * - First `Save` (Ctrl+S) on an unsaved document opens the OS Save Location picker (no silent auto-download).
 * - Subsequent `Save` writes directly in-place to the bound file handle or Tauri atomic path.
 * - `Save As` (Ctrl+Shift+S) always prompts for a new save location/filename and rebinds the session.
 * - `Open` (Ctrl+O) uses the native File Picker when available so opened `.ffd` files can be saved in-place.
 */

export interface FileSystemWritableLike {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FileSystemWritableLike>;
}

interface PickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandleLike>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandleLike[]>;
  __TAURI_INTERNALS__?: unknown;
}

export interface ActiveFileBinding {
  kind: 'fs-handle' | 'tauri-path' | 'virtual';
  name: string;
  path?: string;
  handle?: FileSystemFileHandleLike;
}

export interface SaveFileResult {
  status: 'saved' | 'cancelled' | 'needs-fallback-dialog';
  fileName?: string;
  filePath?: string;
  binding?: ActiveFileBinding;
  inPlace?: boolean;
  virtualBytes?: Uint8Array;
}

export interface OpenFileResult {
  status: 'opened' | 'cancelled' | 'unsupported';
  file?: File;
  binding?: ActiveFileBinding;
}

let activeBinding: ActiveFileBinding | null = null;

export function getActiveFileBinding(): ActiveFileBinding | null {
  return activeBinding;
}

export function setActiveFileBinding(binding: ActiveFileBinding | null): void {
  activeBinding = binding;
}

export function clearActiveFileBinding(): void {
  activeBinding = null;
}

export function buildSuggestedFfdFilename(title: string): string {
  const base = (title || 'nodo-diagram')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'nodo-diagram'}.ffd`;
}

/**
 * Extracts a clean display project title from a saved filename (e.g. "Arsitektur v2.ffd" -> "Arsitektur v2").
 */
export function deriveProjectTitleFromFilename(fileName: string): string {
  const base = fileName
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(ffd|json)$/i, '')
    .trim();
  return base || 'Untitled Diagram';
}

export function shouldSyncTitleOnSave(currentTitle: string, forceSaveAs: boolean): boolean {
  if (forceSaveAs) return true;
  const normalized = currentTitle.trim().toLowerCase();
  return (
    !normalized ||
    normalized === 'untitled diagram' ||
    normalized === 'flowforge poc' ||
    normalized === 'nodo diagram'
  );
}

function getPickerWindow(): PickerWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as PickerWindow) : null;
}

export function isTauriDesktopRuntime(): boolean {
  const w = getPickerWindow();
  return Boolean(w?.__TAURI_INTERNALS__);
}

export async function getTauriDefaultSaveDir(): Promise<string | null> {
  if (!isTauriDesktopRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string>('get_default_save_dir');
  } catch {
    return null;
  }
}

export async function saveProjectToTauriPath(
  fullPath: string,
  bytes: Uint8Array
): Promise<SaveFileResult> {
  const cleanPath = fullPath.trim();
  const finalPath = cleanPath.toLowerCase().endsWith('.ffd')
    ? cleanPath
    : `${cleanPath}.ffd`;
  const displayName = finalPath.split(/[\\/]/).pop() || 'nodo-diagram.ffd';
  await writeBytesToTauriPath(finalPath, bytes);
  const nextBinding: ActiveFileBinding = {
    kind: 'tauri-path',
    name: displayName,
    path: finalPath,
  };
  activeBinding = nextBinding;
  return {
    status: 'saved',
    fileName: displayName,
    filePath: finalPath,
    binding: nextBinding,
    inPlace: true,
  };
}

export async function openNewAppWindow(): Promise<'tauri' | 'browser'> {
  if (isTauriDesktopRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_new_window');
    return 'tauri';
  }
  if (typeof window !== 'undefined') {
    window.open(window.location.href, '_blank', 'noopener');
  }
  return 'browser';
}

export function supportsNativeSavePicker(): boolean {
  const w = getPickerWindow();
  return Boolean(w && typeof w.showSaveFilePicker === 'function');
}

export function supportsNativeOpenPicker(): boolean {
  const w = getPickerWindow();
  return Boolean(w && typeof w.showOpenFilePicker === 'function');
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || name === 'NotAllowedError';
}

async function writeBytesToHandle(
  handle: FileSystemFileHandleLike,
  bytes: Uint8Array
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(new Blob([copy], { type: 'application/zip' }));
  } finally {
    await writable.close();
  }
}

async function writeBytesToTauriPath(path: string, bytes: Uint8Array): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('save_ffd_atomic', {
    path,
    bytes: Array.from(bytes),
  });
}

/**
 * Word / Visio-style Save & Save As:
 * - `forceSaveAs = false`: writes directly in-place if a file location is already bound;
 *   otherwise prompts the user to pick a save location.
 * - `forceSaveAs = true`: always prompts for a new save location/filename.
 * - Never silently auto-downloads! If the browser lacks `showSaveFilePicker` and isn't bound
 *   to a Tauri path, returns `{ status: 'needs-fallback-dialog' }` so the UI can show a clean Save As dialog.
 */
export async function saveProjectBytes(
  bytesOrBuilder: Uint8Array | ((chosenFileName: string) => Uint8Array),
  suggestedTitle: string,
  forceSaveAs = false
): Promise<SaveFileResult> {
  const w = getPickerWindow();
  const resolveBytes = (chosenFileName: string): Uint8Array =>
    typeof bytesOrBuilder === 'function' ? bytesOrBuilder(chosenFileName) : bytesOrBuilder;

  // 1. Direct in-place save when already bound (and not Save As)
  if (!forceSaveAs && activeBinding) {
    if (activeBinding.kind === 'tauri-path' && activeBinding.path && w?.__TAURI_INTERNALS__) {
      await writeBytesToTauriPath(activeBinding.path, resolveBytes(activeBinding.name));
      return {
        status: 'saved',
        fileName: activeBinding.name,
        filePath: activeBinding.path,
        binding: activeBinding,
        inPlace: true,
      };
    }
    if (activeBinding.kind === 'fs-handle' && activeBinding.handle) {
      try {
        await writeBytesToHandle(activeBinding.handle, resolveBytes(activeBinding.name));
        return {
          status: 'saved',
          fileName: activeBinding.name,
          binding: activeBinding,
          inPlace: true,
        };
      } catch (err) {
        if (isAbortError(err)) return { status: 'cancelled' };
        // Fall through to picker if permission expired or file moved
      }
    }
    if (activeBinding.kind === 'virtual') {
      // Already saved once in a fallback browser without File System Access API:
      // Ctrl+S saves directly using the bound filename without popping Save As again!
      const bytes = resolveBytes(activeBinding.name);
      return {
        status: 'saved',
        fileName: activeBinding.name,
        binding: activeBinding,
        inPlace: true,
        virtualBytes: bytes,
      };
    }
  }

  // 2. Native OS Save File Picker (Chromium / Edge / Chrome / Desktop WebView)
  if (w && typeof w.showSaveFilePicker === 'function') {
    const suggestedName = activeBinding?.name || buildSuggestedFfdFilename(suggestedTitle);
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: suggestedName.endsWith('.ffd') ? suggestedName : `${suggestedName}.ffd`,
        types: [
          {
            description: 'Nodo Diagram (.ffd)',
            accept: { 'application/zip': ['.ffd'] },
          },
        ],
      });
      await writeBytesToHandle(handle, resolveBytes(handle.name));
      const nextBinding: ActiveFileBinding = {
        kind: 'fs-handle',
        name: handle.name,
        handle,
      };
      activeBinding = nextBinding;
      return {
        status: 'saved',
        fileName: handle.name,
        binding: nextBinding,
        inPlace: false,
      };
    } catch (err) {
      if (isAbortError(err)) return { status: 'cancelled' };
      throw err;
    }
  }

  // 3. Fallback: let UI show explicit Save As filename/destination dialog instead of silent auto-download
  return { status: 'needs-fallback-dialog' };
}

/**
 * Opens an existing `.ffd` / `.json` file via native OS Open Picker when available,
 * automatically binding the handle so subsequent `Ctrl+S` saves directly back to that file!
 */
export async function openProjectFileWithPicker(): Promise<OpenFileResult> {
  const w = getPickerWindow();
  if (!w || typeof w.showOpenFilePicker !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    const handles = await w.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Nodo Diagram (.ffd, .json)',
          accept: {
            'application/zip': ['.ffd'],
            'application/json': ['.json'],
          },
        },
      ],
    });
    const handle = handles[0];
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    const binding: ActiveFileBinding | undefined = file.name.toLowerCase().endsWith('.ffd')
      ? { kind: 'fs-handle', name: handle.name, handle }
      : undefined;
    if (binding) activeBinding = binding;
    else activeBinding = null;
    return { status: 'opened', file, binding };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    throw err;
  }
}
