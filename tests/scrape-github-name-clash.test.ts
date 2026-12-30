import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeExternalSources } from '../src/core/scrape.js';
import { getVaultConfig } from '../src/core/vault.js';

const repo = (fullName: string) => ({
  full_name: fullName, description: `About ${fullName}`, html_url: `https://github.com/${fullName}`, stargazers_count: 1,
});

describe('scraped GitHub repositories whose names give the same file name', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-github-clash-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ items: [repo('note-app/core'), repo('note/app-core')] })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps both, and a second run adds no copies', async () => {
    const run = () => scrapeExternalSources(getVaultConfig(root), { sources: [{ name: 'Repos', type: 'github', query: 'notes' }] });
    for (const { entries } of [await run(), await run()]) {
      const dayDir = join(root, 'raw', entries[0]!.date);
      const saved = readdirSync(dayDir).map((file) => readFileSync(join(dayDir, file), 'utf-8').split('\n')[0]);
      expect(saved.sort()).toEqual(['# note-app/core', '# note/app-core']);
    }
  });
});
