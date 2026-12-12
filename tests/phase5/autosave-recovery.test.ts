import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAutosaveSession,
  listRecentFiles,
  listVersionSnapshots,
  loadAutosaveSession,
  parseDocumentFromJson,
  saveAutosaveSession,
  saveVersionSnapshot,
  togglePinRecentFile,
  upsertRecentFile,
} from '@/engine/io/persistenceService';
import { STARTER_TEMPLATES } from '@/engine/templates/templates';

describe('Phase 5 Gate — Autosave Crash Recovery, Version Snapshots & Recent/Pinned Files', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('recovers exact unsaved document state after simulated crash and clears cleanly on save', async () => {
    const doc = STARTER_TEMPLATES.find((t) => t.id === 'network-topology')!.build();
    doc.title = 'Unsaved Production Network';

    // Simulate 30s autosave firing before process crash
    await saveAutosaveSession(doc);

    // Simulated restart: load autosave session
    const recoveredEntry = await loadAutosaveSession();
    expect(recoveredEntry).not.toBeNull();
    expect(recoveredEntry?.title).toBe('Unsaved Production Network');

    const restoredDoc = parseDocumentFromJson(recoveredEntry!.payloadJson);
    expect(restoredDoc).toEqual(doc);

    // Explicit save clears crash recovery entry
    await clearAutosaveSession(doc.id);
    expect(await loadAutosaveSession()).toBeNull();
  });

  it('creates, lists, and restores local version snapshots', async () => {
    const v1 = STARTER_TEMPLATES.find((t) => t.id === 'flowchart-basic')!.build();
    v1.title = 'Draft v1';
    await saveVersionSnapshot(v1, 'Baseline v1');

    const v2 = structuredClone(v1);
    v2.title = 'Draft v2';
    await saveVersionSnapshot(v2, 'After review');

    const list = await listVersionSnapshots(v1.id);
    expect(list).toHaveLength(2);
    expect(list[0].label).toBe('After review');
    expect(list[1].label).toBe('Baseline v1');

    const rolledBack = parseDocumentFromJson(list[1].payloadJson);
    expect(rolledBack.title).toBe('Draft v1');
  });

  it('tracks recent files and prioritizes pinned files at the top', async () => {
    await upsertRecentFile('/docs/alpha.ffd', 'Alpha');
    await new Promise((r) => setTimeout(r, 5));
    await upsertRecentFile('/docs/beta.ffd', 'Beta');

    let recents = await listRecentFiles();
    expect(recents[0].path).toBe('/docs/beta.ffd');

    // Pin alpha -> alpha moves to top
    await togglePinRecentFile('/docs/alpha.ffd');
    recents = await listRecentFiles();
    expect(recents[0].path).toBe('/docs/alpha.ffd');
    expect(recents[0].pinned).toBe(true);
  });
});
