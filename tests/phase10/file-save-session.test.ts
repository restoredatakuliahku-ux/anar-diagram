import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSuggestedFfdFilename,
  clearActiveFileBinding,
  getActiveFileBinding,
  openProjectFileWithPicker,
  saveProjectBytes,
  type FileSystemFileHandleLike,
} from '@/engine/io/fileSessionService';

describe('Word/Visio-Style File Session — Save, Save As & In-Place Open', () => {
  const bytes1 = new Uint8Array([80, 75, 3, 4, 1]);
  const bytes2 = new Uint8Array([80, 75, 3, 4, 2]);

  beforeEach(() => {
    clearActiveFileBinding();
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
    delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
    clearActiveFileBinding();
    vi.restoreAllMocks();
  });

  it('prompts Save Location on first Save, saves in-place on second Save, and prompts again on Save As', async () => {
    const writeSpy1 = vi.fn().mockResolvedValue(undefined);
    const closeSpy1 = vi.fn().mockResolvedValue(undefined);
    const handle1: FileSystemFileHandleLike = {
      name: 'sistem-utama.ffd',
      getFile: vi.fn(),
      createWritable: vi.fn().mockResolvedValue({ write: writeSpy1, close: closeSpy1 }),
    };

    const writeSpy2 = vi.fn().mockResolvedValue(undefined);
    const closeSpy2 = vi.fn().mockResolvedValue(undefined);
    const handle2: FileSystemFileHandleLike = {
      name: 'sistem-utama-v2.ffd',
      getFile: vi.fn(),
      createWritable: vi.fn().mockResolvedValue({ write: writeSpy2, close: closeSpy2 }),
    };

    const pickerSpy = vi
      .fn()
      .mockResolvedValueOnce(handle1)
      .mockResolvedValueOnce(handle2);
    (window as unknown as Record<string, unknown>).showSaveFilePicker = pickerSpy;

    // 1. First Save (unsaved) -> opens picker
    const first = await saveProjectBytes(bytes1, 'Sistem Utama', false);
    expect(first.status).toBe('saved');
    expect(first.inPlace).toBe(false);
    expect(first.fileName).toBe('sistem-utama.ffd');
    expect(pickerSpy).toHaveBeenCalledTimes(1);
    expect(writeSpy1).toHaveBeenCalledTimes(1);
    expect(getActiveFileBinding()?.name).toBe('sistem-utama.ffd');

    // 2. Second Save (already bound) -> writes directly in-place WITHOUT opening picker
    const second = await saveProjectBytes(bytes2, 'Sistem Utama', false);
    expect(second.status).toBe('saved');
    expect(second.inPlace).toBe(true);
    expect(second.fileName).toBe('sistem-utama.ffd');
    expect(pickerSpy).toHaveBeenCalledTimes(1);
    expect(writeSpy1).toHaveBeenCalledTimes(2);

    // 3. Save As -> opens picker again and rebinds to handle2
    const saveAs = await saveProjectBytes(bytes2, 'Sistem Utama', true);
    expect(saveAs.status).toBe('saved');
    expect(saveAs.inPlace).toBe(false);
    expect(saveAs.fileName).toBe('sistem-utama-v2.ffd');
    expect(pickerSpy).toHaveBeenCalledTimes(2);
    expect(writeSpy2).toHaveBeenCalledTimes(1);
    expect(getActiveFileBinding()?.name).toBe('sistem-utama-v2.ffd');
  });

  it('returns cancelled cleanly when user aborts Save dialog, and requests fallback dialog when picker API is absent', async () => {
    const abortErr = Object.assign(new Error('User aborted'), { name: 'AbortError' });
    (window as unknown as Record<string, unknown>).showSaveFilePicker = vi
      .fn()
      .mockRejectedValue(abortErr);

    const cancelled = await saveProjectBytes(bytes1, 'Draft', false);
    expect(cancelled.status).toBe('cancelled');
    expect(getActiveFileBinding()).toBeNull();

    // Without File System Access API -> never auto-downloads silently; requests explicit Save As modal
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
    const fallback = await saveProjectBytes(bytes1, 'Draft', false);
    expect(fallback.status).toBe('needs-fallback-dialog');
    expect(buildSuggestedFfdFilename('FlowChart Order #1')).toBe('flowchart-order-1.ffd');
  });

  it('binds opened .ffd handle via openProjectFileWithPicker so subsequent Ctrl+S saves directly in-place', async () => {
    const writeSpy = vi.fn().mockResolvedValue(undefined);
    const closeSpy = vi.fn().mockResolvedValue(undefined);
    const fakeFile = new File([bytes1], 'existing.ffd', { type: 'application/zip' });
    const handle: FileSystemFileHandleLike = {
      name: 'existing.ffd',
      getFile: vi.fn().mockResolvedValue(fakeFile),
      createWritable: vi.fn().mockResolvedValue({ write: writeSpy, close: closeSpy }),
    };

    (window as unknown as Record<string, unknown>).showOpenFilePicker = vi
      .fn()
      .mockResolvedValue([handle]);

    const opened = await openProjectFileWithPicker();
    expect(opened.status).toBe('opened');
    expect(opened.file?.name).toBe('existing.ffd');
    expect(getActiveFileBinding()?.name).toBe('existing.ffd');

    // Subsequent Save writes straight back to `existing.ffd` without needing Save picker!
    const saved = await saveProjectBytes(bytes2, 'Existing', false);
    expect(saved.status).toBe('saved');
    expect(saved.inPlace).toBe(true);
    expect(writeSpy).toHaveBeenCalledTimes(1);
  });
});
