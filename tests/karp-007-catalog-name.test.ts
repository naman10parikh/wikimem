import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateIndex } from '../src/core/index-manager.js';
import { runKarp007 } from '../src/core/observer-patterns/karp-007-summary.js';
import { getVaultConfig } from '../src/core/vault.js';

// On a disk that ignores letter case (macOS, Windows) INDEX.md and index.md are one file. In a wiki that had no
// catalog yet, KARP-007 makes that file, the next ingest adds the catalog to it, and it still goes by INDEX.md.
describe('KARP-007 in a wiki that had no catalog yet', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-karp007-name-'));
    mkdirSync(join(vault, 'wiki'));
    writeFileSync(join(vault, 'wiki', 'acme.md'), '---\ntitle: Acme\n---\n\nAcme makes anvils.\n', 'utf-8');
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(vault, { recursive: true, force: true });
  });

  it('keeps the catalog that an ingest wrote after its first run', async () => {
    const wiki = join(vault, 'wiki');
    const run = () =>
      runKarp007(vault, wiki, [join(wiki, 'acme.md')], new Map(), { providerFactory: async () => null });
    await run();
    await updateIndex(getVaultConfig(vault), [{ title: 'Acme', category: 'entity', summary: 'makes anvils' }]);
    await run();
    expect(readFileSync(join(wiki, 'index.md'), 'utf-8')).toContain('- [[Acme]] — makes anvils');
  });
});
