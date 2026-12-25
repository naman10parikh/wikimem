import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSmartScraper } from '../src/core/scraper.js';
import { getVaultConfig } from '../src/core/vault.js';

const FEED_URL = 'https://example.com/feed';

let root: string;

async function fetchedPages(feed: string): Promise<string[]> {
  const fetched: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === FEED_URL) return new Response(feed);
    fetched.push(url);
    return new Response('<p>Page text</p>');
  });
  await runSmartScraper(
    getVaultConfig(root),
    { sources: [{ name: 'Feed', type: 'rss', url: FEED_URL }] },
    { dryRun: true },
  );
  return fetched;
}

describe('smart scraper feed links', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-feed-links-'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('unwraps CDATA and decodes &amp; in an RSS link', async () => {
    const pages = await fetchedPages(
      '<rss><channel>' +
        '<item><title>One</title><link><![CDATA[https://example.com/one]]></link></item>' +
        '<item><title>Two</title><link>https://example.com/two?a=1&amp;b=2</link></item>' +
        '</channel></rss>',
    );
    expect(pages).toEqual(['https://example.com/one', 'https://example.com/two?a=1&b=2']);
  });

  it('fetches the article of an Atom entry, not its comments feed', async () => {
    const pages = await fetchedPages(
      "<feed><entry><title type='text'>Post</title>" +
        "<link rel='replies' type='application/atom+xml' href='https://example.com/comments'/>" +
        "<link rel='alternate' type='text/html' href='https://example.com/post'/></entry></feed>",
    );
    expect(pages).toEqual(['https://example.com/post']);
  });
});
