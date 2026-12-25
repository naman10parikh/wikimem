import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { processUrl } from '../src/processors/url.js';

function servePage(html: string): void {
  vi.stubGlobal('fetch', async () => new Response(html, { status: 200 }));
}

describe('processUrl title', () => {
  beforeEach(() => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('reads a title tag that has attributes', async () => {
    servePage('<html><head><title data-rh="true">First Post</title></head><body>Text</body></html>');
    expect((await processUrl('https://example.com/a')).title).toBe('First Post');
  });

  it('reads a title that spans lines', async () => {
    servePage('<html><head><title>\n  Second\n  Post\n</title></head><body>Text</body></html>');
    expect((await processUrl('https://example.com/b')).title).toBe('Second Post');
  });

  it('uses the hostname when the title is empty', async () => {
    servePage('<html><head><title></title></head><body>Text</body></html>');
    expect((await processUrl('https://example.com/c')).title).toBe('example.com');
  });
});
