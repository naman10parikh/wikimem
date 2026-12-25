import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getConnectorManager } from '../src/core/connectors.js';
import { handleConnectors } from '../src/mcp-tools-extended.js';

interface SyncOutcome { success: boolean; filesFound?: number; error?: string }

describe('wikimem_connectors sync', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-connector-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('fails when the folder is missing, and clears the error once it is back', async () => {
    const folder = join(root, 'notes');
    const manager = getConnectorManager(root);
    const { id } = manager.add({ name: 'Notes', type: 'folder', path: folder });

    const missing = await handleConnectors(root, { action: 'sync', id }) as SyncOutcome;
    expect(missing.success).toBe(false);
    expect(missing.error).toContain(folder);
    expect(manager.get(id)!.status).toBe('error');
    expect(manager.get(id)!.lastSyncAt).toBeUndefined();

    mkdirSync(folder);
    writeFileSync(join(folder, 'a.md'), '# A\n');
    const found = await handleConnectors(root, { action: 'sync', id }) as SyncOutcome;
    expect(found.success).toBe(true);
    expect(found.filesFound).toBe(1);
    expect(manager.get(id)!.status).toBe('active');
    expect(manager.get(id)!.errorMessage).toBeUndefined();
  });
});
