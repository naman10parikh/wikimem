import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig, readWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

const response = [
  '```page',
  'TITLE: Setup Guide',
  'CATEGORY: sources',
  'TAGS: setup',
  'SUMMARY: How to set it up',
  '---',
  'Run this first:',
  '',
  '```bash',
  'pnpm install',
  '```',
  '',
  'Then read [[Next Steps]].',
  '```',
  '',
  'Some words between the pages.',
  '',
  '```page',
  'TITLE: Next Steps',
  'CATEGORY: concepts',
  'TAGS: setup',
  'SUMMARY: What comes next',
  '---',
  'The second page.',
  '```',
].join('\n');

const provider: LLMProvider = {
  name: 'mock',
  async chat() {
    return { content: response, model: 'mock-model', tokensUsed: { input: 1, output: 1 } };
  },
  async isAvailable() {
    return true;
  },
};

describe('pages with code blocks', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-code-'));
    mkdirSync(join(root, 'raw'), { recursive: true });
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the code block and the text after it', async () => {
    const config = getVaultConfig(root);
    const source = join(config.rawDir, 'setup.md');
    writeFileSync(source, 'Notes on installing the tool.', 'utf-8');

    const result = await ingestSource(source, config, provider, { verbose: false });

    expect(result.pagesUpdated).toBe(2);
    const first = readWikiPage(join(config.wikiDir, 'sources', 'setup-guide.md'));
    expect(first.content.trim()).toBe(
      'Run this first:\n\n```bash\npnpm install\n```\n\nThen read [[Next Steps]].',
    );
    const second = readWikiPage(join(config.wikiDir, 'concepts', 'next-steps.md'));
    expect(second.content.trim()).toBe('The second page.');
  });
});
