import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncRss } from '../src/core/sync/rss.js';

const FEED_URL = 'https://example.com/feed.xml';
const FEED = `<rss version="2.0"><channel>
<item><title>\u4f1a\u8b70</title><link>https://example.com/a</link><description>A</description></item>
<item><title>\u8a08\u753b</title><link>https://example.com/b</link><description>B</description></item>
<item><title>Open Thread</title><link>https://example.com/c</link><description>C</description></item>
<item><title>Open Thread</title><link>https://example.com/d</link><description>D</description></item>
<item><description>E</description></item>
<item><description>F</description></item>
</channel></rss>`;

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-rss-'));
  vi.stubGlobal('fetch', async (url: string) => new Response(url === FEED_URL ? FEED : 'page'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

describe('RSS file names', () => {
  it('saves every distinct item once', async () => {
    const options = { vaultRoot: root, feedUrl: FEED_URL, feedName: 'test' };

    const first = await syncRss(options);
    expect(first.errors).toEqual([]);
    expect(first.filesWritten).toBe(6);

    const second = await syncRss(options);
    expect(second.filesWritten).toBe(0);
  });
});
