import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { processUrl } from '../src/processors/url.js';

describe('processUrl on a binary file', () => {
  beforeEach(() => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('refuses a PDF instead of returning its bytes as text', async () => {
    vi.stubGlobal('fetch', async () => new Response('%PDF-1.5 binary bytes', {
      status: 200,
      headers: { 'content-type': 'application/pdf' },
    }));
    await expect(processUrl('https://example.com/paper.pdf')).rejects.toThrow('application/pdf');
  });

  it('still reads an HTML page', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html><head><title>Post</title></head><body>Text</body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }));
    expect((await processUrl('https://example.com/post')).title).toBe('Post');
  });
});
