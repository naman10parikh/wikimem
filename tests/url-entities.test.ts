import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import { processUrl } from '../src/processors/url.js';
import type { LLMProvider } from '../src/providers/types.js';

const provider: LLMProvider = {
  name: 'mock',
  async chat() {
    return {
      content: '```page\nTITLE: Some Page\nCATEGORY: sources\nTAGS: test\nSUMMARY: A page\n---\nGenerated body.\n```',
      model: 'mock-model',
      tokensUsed: { input: 1, output: 1 },
    };
  },
  async isAvailable() {
    return true;
  },
};

function servePage(html: string): void {
  vi.stubGlobal('fetch', async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } }));
}

describe('web page entities', () => {
  let root = '';

  beforeEach(() => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
    root = mkdtempSync(join(tmpdir(), 'wikimem-entities-'));
    mkdirSync(join(root, 'raw'));
    mkdirSync(join(root, 'wiki'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('decodes them in the title and the body', async () => {
    servePage('<html><head><title>What&#8217;s New &amp; Next</title></head><body>Don&#39;t panic &#x1F600; use &amp;lt;b&amp;gt;</body></html>');

    const result = await processUrl('https://example.com/a');

    expect(result.title).toBe('What\u2019s New & Next');
    expect(result.content).toContain('Don\'t panic \u{1F600} use &lt;b&gt;');
  });

  it('names the raw file after the site when the decoded title has no letters or digits', { timeout: 15000 }, async () => {
    servePage('<html><head><title>&#128512;</title></head><body>Text</body></html>');

    const result = await ingestSource('https://example.com/b', getVaultConfig(root), provider, { verbose: false });

    expect(result.title).toBe('\u{1F600}');
    expect(basename(result.rawPath)).toBe('example-com.md');
  });
});
