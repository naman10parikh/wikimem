import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { ConnectorManager } from '../src/core/connectors.js';

describe('connector on a folder that holds the vault', () => {
  let folder: string;
  let vault: string;
  let manager: ConnectorManager;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'wikimem-own-vault-'));
    vault = join(folder, 'vault');
    mkdirSync(join(vault, 'wiki', 'sources'), { recursive: true });
    mkdirSync(join(vault, 'raw'));
    writeFileSync(join(folder, 'notes.md'), 'notes');
    writeFileSync(join(vault, 'wiki', 'sources', 'notes.md'), 'page');
    writeFileSync(join(vault, 'raw', 'notes.md'), 'notes');
    writeFileSync(join(vault, 'config.yaml'), 'provider: ollama');
    writeFileSync(join(vault, 'AGENTS.md'), 'schema');
    manager = new ConnectorManager(vault);
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('does not take in the pages and copies the vault wrote itself', async () => {
    // The glob shuts out .wikimem-connectors.json, which add() writes in the vault
    const connector = manager.add({ type: 'folder', name: 'Notes', path: folder, excludeGlobs: ['.*'] });

    const files = await manager.scanFiles(connector);

    expect(files.map((f) => relative(folder, f))).toEqual(['notes.md']);
  });

  it('still reads a connector placed inside raw/', async () => {
    const connector = manager.add({ type: 'rss', name: 'Feed', path: join(vault, 'raw') });

    const files = await manager.scanFiles(connector);

    expect(files.map((f) => relative(vault, f))).toEqual([join('raw', 'notes.md')]);
  });
});
