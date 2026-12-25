import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: async (source: string) => ({
    title: source,
    pagesUpdated: 2,
    linksAdded: 0,
    rawPath: source,
  }),
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));

import { readAuditTrail } from '../src/core/audit-trail.js';
import { runSmartScraper } from '../src/core/scraper.js';
import { getVaultConfig } from '../src/core/vault.js';

const FEED = ['One', 'Two', 'Three']
  .map((t) => `<item><title>${t}</title><description>Text ${t}</description></item>`)
  .join('');

let root: string;

describe('runSmartScraper page count', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-page-count-'));
    vi.stubGlobal('fetch', async () => new Response(`<rss><channel>${FEED}</channel></rss>`));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('adds the pages of a source once, not once per item', async () => {
    const result = await runSmartScraper(getVaultConfig(root), {
      sources: [{ name: 'Feed', type: 'rss', url: 'https://example.com/feed' }],
    });

    expect(result.filesDeposited).toBe(3);
    expect(result.pagesCreated).toBe(6);
    expect(readAuditTrail(root)[0]?.summary).toContain('created 6 pages');
  });
});
