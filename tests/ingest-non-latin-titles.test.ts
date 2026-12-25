import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig, listWikiPages, readWikiPage, slugify } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

function page(title: string, body: string): string {
  return ['```page', `TITLE: ${title}`, 'CATEGORY: concepts', 'TAGS: city', 'SUMMARY: A city', '---', body, '```'].join('\n');
}

describe('ingest with non-Latin titles', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-non-latin-'));
    mkdirSync(join(root, 'wiki', 'concepts'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'index.md'), '# Wiki Index\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '# Wiki Log\n', 'utf-8');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes one file per page', async () => {
    const config = getVaultConfig(root);
    const provider: LLMProvider = {
      name: 'mock',
      async chat() {
        return {
          content: [page('東京', 'The capital.'), page('大阪', 'A port city.')].join('\n\n'),
          model: 'mock-model',
          tokensUsed: { input: 1, output: 1 },
        };
      },
      async isAvailable() {
        return true;
      },
    };
    const source = join(root, 'raw', 'cities.md');
    writeFileSync(source, 'Notes about two cities in Japan.', 'utf-8');

    const result = await ingestSource(source, config, provider, { verbose: false });

    expect(result.pagesUpdated).toBe(2);
    const titles = listWikiPages(join(config.wikiDir, 'concepts')).map((p) => readWikiPage(p).title);
    expect(titles.sort()).toEqual(['東京', '大阪'].sort());
  });

  it('keeps mixed titles apart and leaves Latin slugs as they were', () => {
    expect(slugify('React 入門')).not.toBe(slugify('React 上級'));
    expect(slugify('Hello! @World #2024')).toBe('hello-world-2024');
    expect(slugify('Café')).toBe('caf');
  });

  it('keeps long mixed titles apart and fits a file name', () => {
    const long = 'Effects of β-amyloid on memory '.repeat(4);
    expect(slugify(`${long}in mice`)).not.toBe(slugify(`${long}in rats`));

    const cut = slugify('漢'.repeat(300));
    expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(200);
    expect(cut).toMatch(/^漢+$/);
  });
});
