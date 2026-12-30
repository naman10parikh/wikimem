import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig, listWikiPages, readWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

function page(title: string, body: string): string {
  return ['```page', `TITLE: ${title}`, 'CATEGORY: concepts', 'TAGS: test', 'SUMMARY: A page', '---', body, '```'].join('\n');
}

describe('ingest of titles that share a file name', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-title-clash-'));
    mkdirSync(join(root, 'wiki', 'concepts'), { recursive: true });
    mkdirSync(join(root, 'raw'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Ingests one new source whose pages have these titles, and gives back the title and text of every page on disk */
  async function ingest(name: string, titles: string[]): Promise<Record<string, string>> {
    const provider: LLMProvider = {
      name: 'mock',
      chat: async () => ({
        content: titles.map((title) => page(title, `${name}: about ${title}`)).join('\n\n'),
        model: 'mock-model',
        tokensUsed: { input: 1, output: 1 },
      }),
      isAvailable: async () => true,
    };
    const source = join(root, 'raw', `${name}.md`);
    writeFileSync(source, `Notes from ${name} on ${titles.join(' and ')}.`, 'utf-8');
    await ingestSource(source, getVaultConfig(root), provider, { verbose: false, force: true });
    return Object.fromEntries(
      listWikiPages(join(root, 'wiki', 'concepts')).map(readWikiPage).map((p) => [p.title, p.content.trim()]),
    );
  }

  it('keeps a page for each title, and a second source updates each in place', async () => {
    const titles = ['C++', 'C#', 'Müller', 'Möller', 'Phở', 'Phố'];
    expect(Object.keys(await ingest('first', titles)).sort()).toEqual([...titles].sort());

    const pages = await ingest('second', ['C#', 'Müller']);
    expect(Object.keys(pages).sort()).toEqual([...titles].sort());
    expect(pages['C#']).toBe('second: about C#');
    expect(pages['C++']).toBe('first: about C++');
    expect(pages['Müller']).toBe('second: about Müller');
  });

  it('still takes two spellings of one title for one page', async () => {
    await ingest('first', ['GPT-4 (OpenAI)']);
    expect(await ingest('second', ['GPT 4: OpenAI'])).toEqual({ 'GPT 4: OpenAI': 'second: about GPT 4: OpenAI' });
  });
});
