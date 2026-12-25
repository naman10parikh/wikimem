import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateIndex } from '../src/core/index-manager.js';
import { getVaultConfig } from '../src/core/vault.js';

describe('updateIndex sections', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-index-section-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not split a heading that only starts with the category', async () => {
    const config = getVaultConfig(root);
    writeFileSync(config.indexPath, '# Wiki Index\n\n## Concepts\n\n## Syntheses\n');

    await updateIndex(config, [{ title: 'RAG', category: 'concept', summary: 'Finds passages.' }]);
    await updateIndex(config, [{ title: 'BM25', category: 'concepts', summary: 'Ranks by words.' }]);

    const lines = readFileSync(config.indexPath, 'utf-8').split('\n');
    expect(lines.filter((l) => l === '## Concepts')).toHaveLength(1);
    expect(lines.filter((l) => l === '## Concept')).toHaveLength(1);
    expect(lines.find((l) => l.startsWith('- [[RAG]]'))?.endsWith('Finds passages.')).toBe(true);
    expect(lines[lines.indexOf('## Concepts') + 1]?.startsWith('- [[BM25]]')).toBe(true);
  });
});
