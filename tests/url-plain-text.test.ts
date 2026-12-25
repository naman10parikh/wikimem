import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { processUrl } from '../src/processors/url.js';

describe('processUrl on a plain text file', () => {
  beforeEach(() => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function serve(body: string): void {
    vi.stubGlobal('fetch', async () => new Response(body, {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    }));
  }

  it('keeps angle brackets and line breaks', async () => {
    const markdown = '# API\n\nReturns Promise<string>.\n\n- one\n- two';
    serve(markdown);
    expect((await processUrl('https://example.com/README.md')).content).toContain(markdown);
  });

  it('still strips an HTML page served as plain text', async () => {
    serve('<html><head><title>Post</title></head><body><p>Text</p></body></html>');
    expect((await processUrl('https://example.com/post')).content).not.toContain('<p>');
  });
});
