import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWikiPage } from '../src/core/vault.js';
import { runKarp003 } from '../src/core/observer-patterns/karp-003-categorize.js';
import { runKarp010 } from '../src/core/observer-patterns/karp-010-citations.js';

describe('KARP writers leave a page with broken frontmatter alone', () => {
  let root: string;
  let page: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'karp-broken-'));
    mkdirSync(join(root, 'wiki'));
    page = join(root, 'wiki', 'acme.md');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('KARP-003 does not stack a second frontmatter block', async () => {
    const raw = '---\ntitle: Acme: a company\ntype: entity\n---\n\nAcme is a company.\n';
    writeFileSync(page, raw, 'utf-8');
    expect(() => readWikiPage(page)).toThrow();

    const result = await runKarp003([page], { providerFactory: async () => null });

    expect(readFileSync(page, 'utf-8')).toBe(raw);
    expect(result.pagesUpdated).toBe(0);
  });

  it('KARP-010 does not stack a second frontmatter block', async () => {
    const raw = '---\ntitle: Acme: a paper\ntype: source\n---\n\n[Paper](https://arxiv.org/abs/2401.00001)\n';
    writeFileSync(page, raw, 'utf-8');
    expect(() => readWikiPage(page)).toThrow();

    const result = await runKarp010([page]);

    expect(readFileSync(page, 'utf-8')).toBe(raw);
    expect(result.pagesUpdated).toBe(0);
  });
});
