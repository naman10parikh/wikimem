import { describe, it, expect, afterEach, vi } from 'vitest';
import { previewRss } from '../src/core/sync/rss.js';

const FEED = `<feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>One</title>
<link rel="self" href="https://example.com/api/1"/>
<link rel="alternate" href="https://example.com/post/1"/></entry>
<entry><title>Two</title>
<link href="https://example.com/api/2" rel="self"/>
<link href="https://example.com/post/2" rel="alternate"/></entry>
<entry><title>Three</title>
<link href="https://example.com/post/3"/></entry>
</feed>`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Atom entry links', () => {
  it('prefers the alternate link in either attribute order', async () => {
    vi.stubGlobal('fetch', async () => new Response(FEED));

    const preview = await previewRss({
      vaultRoot: '/unused',
      feedUrl: 'https://example.com/atom.xml',
      feedName: 'test',
    });

    expect(preview.items.map((i) => i.id)).toEqual([
      'https://example.com/post/1',
      'https://example.com/post/2',
      'https://example.com/post/3',
    ]);
  });
});
