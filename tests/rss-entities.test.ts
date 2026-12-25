import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewRss, syncRss } from '../src/core/sync/rss.js';

const FEED_URL = 'https://example.com/feed.xml';
const RSS = `<rss><channel><item>
<title>Q&amp;A: it&#8217;s here</title>
<link>https://example.com/a?id=1&amp;lang=en</link>
<description>&lt;p&gt;Big &lt;b&gt;news&lt;/b&gt;&lt;/p&gt;</description>
</item></channel></rss>`;
const COMPARISON = `<rss><channel><item>
<title>Maths</title>
<link>https://example.com/maths</link>
<description>When a &lt; b and c &gt; d</description>
</item></channel></rss>`;
const ATOM = `<feed><entry>
<title>Use the &lt;details&gt; tag</title>
<link rel="alternate" href="https://example.com/b?id=2&amp;lang=en"/>
<summary><![CDATA[<p>R&amp;D notes</p>]]></summary>
</entry></feed>`;

describe('RSS entity decoding', () => {
  let vault: string;
  let fetched: string[];
  let feed: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-rss-entities-'));
    fetched = [];
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      fetched.push(String(input));
      return new Response(String(input) === FEED_URL ? feed : '<p>Article</p>');
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(vault, { recursive: true, force: true });
  });

  function savedItem(): string {
    const day = readdirSync(join(vault, 'raw'))[0]!;
    const file = readdirSync(join(vault, 'raw', day))[0]!;
    return readFileSync(join(vault, 'raw', day, file), 'utf-8');
  }

  it('fetches and saves the real link, and saves readable text', async () => {
    feed = RSS;
    const result = await syncRss({ vaultRoot: vault, feedUrl: FEED_URL, feedName: 'Test', topics: ['Q&A'] });
    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(1);
    expect(fetched[1]).toBe('https://example.com/a?id=1&lang=en');

    const md = savedItem();
    expect(md).toContain('url: "https://example.com/a?id=1&lang=en"');
    expect(md).toContain('# Q&A: it\u2019s here');
    expect(md).toContain('Big news');
    expect(md).not.toContain('&lt;');
  });

  it('keeps the text between a less-than and a greater-than sign', async () => {
    feed = COMPARISON;
    await syncRss({ vaultRoot: vault, feedUrl: FEED_URL, feedName: 'Test' });
    expect(savedItem()).toContain('When a < b and c > d');
  });

  it('decodes Atom links and keeps a tag name written in a title', async () => {
    feed = ATOM;
    const preview = await previewRss({ vaultRoot: vault, feedUrl: FEED_URL, feedName: 'Test', topics: ['R&D'] });
    expect(preview.items).toHaveLength(1);
    expect(preview.items[0]!.id).toBe('https://example.com/b?id=2&lang=en');
    expect(preview.items[0]!.title).toBe('Use the <details> tag');
  });
});
