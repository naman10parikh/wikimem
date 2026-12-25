import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectorManager } from '../src/core/connectors.js';

describe('auto-sync after a failed file', () => {
  let vault: string;
  let folder: string;
  const managers: ConnectorManager[] = [];

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-watch-vault-'));
    folder = mkdtempSync(join(tmpdir(), 'wikimem-watch-folder-'));
  });

  afterEach(() => {
    for (const manager of managers.splice(0)) {
      for (const connector of manager.getAll()) manager.remove(connector.id);
    }
    rmSync(vault, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });

  it('watches the folder again after a restart', () => {
    const before = new ConnectorManager(vault);
    managers.push(before);
    const { id } = before.add({ type: 'folder', name: 'Notes', path: folder, autoSync: true });
    before.updateStatus(id, 'error', { errorMessage: 'Failed to ingest broken.pdf' });

    const after = new ConnectorManager(vault);
    managers.push(after);
    after.startAllWatchers();

    const { watchers } = after as unknown as { watchers: Map<string, unknown> };
    expect(watchers.has(id)).toBe(true);
  });
});
