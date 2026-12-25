import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: async (source: string) => ({
    title: source,
    pagesUpdated: 0,
    linksAdded: 0,
    rawPath: source,
    rejected: true,
    rejectionReason: 'High word overlap (90%) with existing page "One"',
  }),
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));

import { readAuditTrail } from '../src/core/audit-trail.js';
import { runSmartScraper } from '../src/core/scraper.js';
import { getVaultConfig } from '../src/core/vault.js';

let root: string;

describe('smart scraper when ingest turns a duplicate away', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-rejected-'));
    vi.stubGlobal('fetch', async () =>
      new Response('<rss><channel><item><title>One</title><description>Text</description></item></channel></rss>'),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('reports the item as not ingested, with the reason', async () => {
    const result = await runSmartScraper(getVaultConfig(root), {
      sources: [{ name: 'Feed', type: 'rss', url: 'https://example.com/feed' }],
    });

    expect(result.actions[0]?.deposited).toBe(true);
    expect(result.actions[0]?.ingested).toBe(false);
    expect(result.actions[0]?.skippedReason).toContain('High word overlap');
    expect(readAuditTrail(root)[0]?.pagesAffected).toEqual([]);
  });
});
