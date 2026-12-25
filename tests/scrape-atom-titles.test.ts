import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeExternalSources } from '../src/core/scrape.js';
import { getVaultConfig } from '../src/core/vault.js';

const FEED = ['Alpha', 'Beta']
  .map(
    (t) =>
      `<entry xml:lang="en"><title type="html">${t}</title><link href="https://example.com/${t}"/>` +
      `<summary type="html">Text of ${t}</summary></entry>`,
  )
  .join('');

let root: string;

describe('wikimem scrape on an Atom feed with attributes on its tags', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-atom-titles-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    vi.stubGlobal('fetch', async () => new Response(`<feed>${FEED}</feed>`));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('saves one file per entry, with its title and summary', async () => {
    const result = await scrapeExternalSources(getVaultConfig(root), {
      sources: [{ name: 'Atom', type: 'rss', url: 'https://example.com/atom' }],
    });

    expect(result.filesDeposited).toBe(2);
    const dayDir = join(root, 'raw', result.entries[0]!.date);
    expect(readdirSync(dayDir).sort()).toEqual(['alpha.md', 'beta.md']);
    const alpha = readFileSync(join(dayDir, 'alpha.md'), 'utf-8');
    expect(alpha).toContain('# Alpha');
    expect(alpha).toContain('Text of Alpha');
  });
});
