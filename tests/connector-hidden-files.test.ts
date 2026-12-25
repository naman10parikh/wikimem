import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { ConnectorManager } from '../src/core/connectors.js';

describe('connector hidden files', () => {
  let vault: string;
  let folder: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-hidden-vault-'));
    folder = mkdtempSync(join(tmpdir(), 'wikimem-hidden-folder-'));
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });

  it('leaves hidden files and folders out of a sync', async () => {
    mkdirSync(join(folder, 'old-vault', '.wikimem'), { recursive: true });
    writeFileSync(join(folder, 'old-vault', '.wikimem', 'tokens.json'), '{}');
    writeFileSync(join(folder, '.settings.json'), '{}');
    writeFileSync(join(folder, 'notes.md'), 'notes');
    const manager = new ConnectorManager(vault);
    const connector = manager.add({ type: 'folder', name: 'Notes', path: folder });

    const files = await manager.scanFiles(connector);

    expect(files.map((f) => relative(folder, f))).toEqual(['notes.md']);
  });
});
