import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runKarp003 } from '../src/core/observer-patterns/karp-003-categorize.js';

describe('KARP-003 folder hints', () => {
  let root: string;
  let wikiDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'karp-hints-'));
    wikiDir = join(root, 'projects', 'notes', 'wiki');
    mkdirSync(join(wikiDir, 'projects'), { recursive: true });
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('ignores folders above the wiki', async () => {
    const page = join(wikiDir, 'acme.md');
    writeFileSync(page, '---\ntitle: Acme\ntype: entity\n---\n\nAcme makes anvils.\n', 'utf-8');
    const result = await runKarp003([page], { dryRun: true, providerFactory: async () => null });
    expect(result.updates[0]?.newCategory).toBe('entity');
  });

  it('still uses folders inside the wiki', async () => {
    const page = join(wikiDir, 'projects', 'anvil.md');
    writeFileSync(page, '---\ntitle: Anvil\n---\n\nAnvil work.\n', 'utf-8');
    const result = await runKarp003([page], { dryRun: true, providerFactory: async () => null });
    expect(result.updates[0]?.newCategory).toBe('project');
  });
});
