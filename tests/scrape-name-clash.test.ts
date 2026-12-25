import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrapeExternalSources } from '../src/core/scrape.js';
import { runSmartScraper } from '../src/core/scraper.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { UserConfig } from '../src/core/config.js';

const FEED_URL = 'https://example.com/feed';
const FEED = `<rss><channel>
<item><title>\u6771\u4eac</title><link>https://example.com/tokyo</link><description>Text 1</description></item>
<item><title>\u5927\u962a</title><link>https://example.com/osaka</link><description>Text 2</description></item>
<item><title>Weekly update</title><link>https://example.com/week-1</link><description>Text 3</description></item>
<item><title>Weekly update</title><link>https://example.com/week-2</link><description>Text 4</description></item>
<item><title>Open Thread</title><description>Text 5</description></item>
<item><title>Open Thread</title><description>Text 6</description></item>
<item><description>Text 7</description></item>
<item><description>Text 8</description></item>
</channel></rss>`;
const ALL_TEXTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Text ${n}`);
const USER_CONFIG: UserConfig = { sources: [{ name: 'Feed', type: 'rss', url: FEED_URL }] };

let root: string;

/** The text of every saved item, without hidden files, which ingest skips */
function savedTexts(): string[] {
  const rawDir = join(root, 'raw');
  return readdirSync(rawDir)
    .flatMap((day) => readdirSync(join(rawDir, day)).map((name) => ({ name, path: join(rawDir, day, name) })))
    .filter(({ name }) => !name.startsWith('.'))
    .map(({ path }) => readFileSync(path, 'utf-8').match(/Text \d/)?.[0] ?? '')
    .sort();
}

describe('scraped items whose titles give the same file name', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-name-clash-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    vi.stubGlobal('fetch', async (url: string) => new Response(url === FEED_URL ? FEED : 'page'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('wikimem scrape keeps every item, and a second run adds no copies', async () => {
    await scrapeExternalSources(getVaultConfig(root), USER_CONFIG);
    expect(savedTexts()).toEqual(ALL_TEXTS);
    await scrapeExternalSources(getVaultConfig(root), USER_CONFIG);
    expect(savedTexts()).toEqual(ALL_TEXTS);
  });

  it('the smart scraper keeps every item, and a second run adds no copies', async () => {
    await runSmartScraper(getVaultConfig(root), USER_CONFIG, { dryRun: true });
    expect(savedTexts()).toEqual(ALL_TEXTS);
    await runSmartScraper(getVaultConfig(root), USER_CONFIG, { dryRun: true });
    expect(savedTexts()).toEqual(ALL_TEXTS);
  });
});
