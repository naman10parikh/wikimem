import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeExternalSources } from '../src/core/scrape.js';
import { runSmartScraper } from '../src/core/scraper.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { UserConfig } from '../src/core/config.js';

const GOOD = '# My Page\n\nThe good copy from this morning';
const userConfig: UserConfig = {
  sources: [{ name: 'My Page', type: 'url', url: 'https://example.com/page' }],
};

let root: string;
let file: string;

describe('url source that answers with an HTTP error', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-scrape-url-'));
    const dateDir = join(root, 'raw', new Date().toISOString().split('T')[0] ?? '');
    mkdirSync(dateDir, { recursive: true });
    mkdirSync(join(root, 'wiki'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'log.md'), '# Log\n', 'utf-8');
    file = join(dateDir, 'my-page.md');
    writeFileSync(file, GOOD, 'utf-8');
    vi.stubGlobal('fetch', async () => new Response('<h1>Server error</h1>', { status: 500 }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('runSmartScraper reports the failure and keeps the earlier copy', async () => {
    const result = await runSmartScraper(getVaultConfig(root), userConfig, { dryRun: true });

    expect(result.filesDeposited).toBe(0);
    expect(result.actions[0]?.deposited).toBe(false);
    expect(result.actions[0]?.skippedReason).toContain('https://example.com/page');
    expect(readFileSync(file, 'utf-8')).toBe(GOOD);
  });

  it('scrapeExternalSources counts no file and keeps the earlier copy', async () => {
    const result = await scrapeExternalSources(getVaultConfig(root), userConfig);

    expect(result.filesDeposited).toBe(0);
    expect(readFileSync(file, 'utf-8')).toBe(GOOD);
  });
});
