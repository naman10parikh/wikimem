import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateIndex } from '../src/core/index-manager.js';
import { getVaultConfig } from '../src/core/vault.js';

describe('updateIndex with a page named in another summary', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-index-mention-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('gives the page its own entry, and updates that entry on the next run', async () => {
    const config = getVaultConfig(root);
    writeFileSync(config.indexPath, '# Wiki Index\n\n## Concepts\n');

    await updateIndex(config, [
      { title: 'RAG', category: 'concepts', summary: 'Builds on [[Vector Search]].' },
      { title: 'Vector Search', category: 'concepts', summary: 'Finds near neighbours.' },
    ]);
    const entries = (): string[] =>
      readFileSync(config.indexPath, 'utf-8').split('\n').filter((l) => l.startsWith('- [[Vector Search]]'));
    expect(entries()).toHaveLength(1);

    await updateIndex(config, [{ title: 'Vector Search', category: 'concepts', summary: 'Second version.' }]);
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toContain('Second version.');
    expect(readFileSync(config.indexPath, 'utf-8')).toContain('Builds on [[Vector Search]].');
  });
});
