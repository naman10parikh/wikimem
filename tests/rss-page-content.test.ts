import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncRss } from '../src/core/sync/rss.js';

const FEED_URL = 'https://example.com/feed.xml';
const FEED = '<rss><channel><item><title>Post</title><link>https://example.com/post</link><description>Short</description></item></channel></rss>';
const PAGE = `<html><head><style type="text/css">${'.a{color:red}'.repeat(600)}</style>`
  + '<script>window.tracker = 1;</script></head><body><p>The real article text</p></body></html>';

describe('RSS full page content', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-rss-page-'));
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => new Response(String(input) === FEED_URL ? FEED : PAGE)));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(vault, { recursive: true, force: true });
  });

  it('saves the article text, not the styles and scripts before it', async () => {
    const result = await syncRss({ vaultRoot: vault, feedUrl: FEED_URL, feedName: 'Test' });
    expect(result.filesWritten).toBe(1);

    const day = readdirSync(join(vault, 'raw'))[0]!;
    const file = readdirSync(join(vault, 'raw', day))[0]!;
    const md = readFileSync(join(vault, 'raw', day, file), 'utf-8');
    expect(md).toContain('The real article text');
    expect(md).not.toContain('color:red');
    expect(md).not.toContain('window.tracker');
  });
});
