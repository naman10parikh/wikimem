import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { FSWatcher } from 'chokidar';
import { ConnectorManager } from '../src/core/connectors.js';

describe('connector globs', () => {
  let vault: string;
  let folder: string;
  let manager: ConnectorManager;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-connector-vault-'));
    folder = mkdtempSync(join(tmpdir(), 'wikimem-connector-folder-'));
    mkdirSync(join(folder, 'docs'));
    mkdirSync(join(folder, 'private'));
    mkdirSync(join(folder, 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(folder, 'notes.md'), 'notes');
    writeFileSync(join(folder, 'data.json'), '{}');
    writeFileSync(join(folder, 'docs', 'guide.md'), 'guide');
    writeFileSync(join(folder, 'private', 'salary.md'), 'private');
    writeFileSync(join(folder, 'node_modules', 'pkg', 'README.md'), 'package');
    manager = new ConnectorManager(vault);
  });

  afterEach(() => {
    for (const connector of manager.getAll()) manager.remove(connector.id);
    rmSync(vault, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });

  it.each(['private/**', 'private/'])('leaves excluded and not included files out of a sync (%s)', async (excluded) => {
    const connector = manager.add({
      type: 'folder',
      name: 'Notes',
      path: folder,
      includeGlobs: ['*.md'],
      excludeGlobs: [excluded],
    });

    const files = await manager.scanFiles(connector);

    expect(files.map((f) => relative(folder, f)).sort()).toEqual([join('docs', 'guide.md'), 'notes.md']);
  });

  // The form splits what was typed at each comma, so the braces arrive in two halves
  it.each([['./private/**'], ['private\\**'], ['Private'], ['{private', 'secret}/**'], ['*.{key', 'csv}', 'salary.md']])(
    'shuts a private file out however the pattern is written (%s)',
    async (...excluded) => {
      const connector = manager.add({ type: 'folder', name: 'Notes', path: folder, excludeGlobs: ['node_modules', ...excluded] });

      const files = (await manager.scanFiles(connector)).map((f) => relative(folder, f));

      expect(files).toContain('notes.md');
      expect(files).not.toContain(join('private', 'salary.md'));
    },
  );

  it('does not watch the folders excluded by default', async () => {
    const connector = manager.add({ type: 'folder', name: 'Notes', path: folder, autoSync: true });
    const { watchers } = manager as unknown as { watchers: Map<string, FSWatcher> };
    const watcher = watchers.get(connector.id)!;
    await new Promise<void>((resolve) => watcher.once('ready', () => resolve()));

    const watched = Object.keys(watcher.getWatched());

    expect(watched.some((dir) => dir.endsWith('docs'))).toBe(true);
    expect(watched.some((dir) => dir.includes('node_modules'))).toBe(false);
  });
});
