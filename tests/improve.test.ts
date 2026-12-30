import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { improveWiki } from '../src/core/improve.js';
import { getVaultConfig, readWikiPage, writeWikiPage } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('improve', () => {
  let root: string;

  // A temporary folder outside this repository: improve commits when its vault is inside a git repository
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-improve-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('titles a page made for a broken link with the link, not the lint message', async () => {
    const prompts: string[] = [];
    const provider: LLMProvider = {
      name: 'stub',
      async chat(messages) {
        prompts.push(messages.map((m) => m.content).join('\n'));
        return { content: 'It finds near neighbours.', model: 'stub', tokensUsed: { input: 0, output: 0 } };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    writeWikiPage(join(config.wikiDir, 'notes.md'), 'We compared [[Vector Search|vectors]] with keywords.', {
      title: 'Notes',
      summary: 'Notes on search',
    });

    // A threshold above 100 makes improve act whatever the score is
    await improveWiki(config, provider, { threshold: 101, dryRun: false });

    const created = join(config.wikiDir, 'concepts', 'vector-search.md');
    expect(existsSync(created)).toBe(true);
    expect(readWikiPage(created).title).toBe('Vector Search');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Create a wiki page for "Vector Search".');
    expect(prompts[0]).toContain('From "Notes"');
  });

  it('makes a page for a broken link in another alphabet, and for a very long one', async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        return { content: 'It finds near neighbours.', model: 'stub', tokensUsed: { input: 0, output: 0 } };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const links = ['word '.repeat(75).trim(), 'Поиск по векторам'];
    writeWikiPage(join(config.wikiDir, 'notes.md'), `We compared [[${links.join(']] with [[')}]].`, {
      title: 'Notes',
      summary: 'Notes on search',
    });

    await improveWiki(config, provider, { threshold: 101, dryRun: false });

    const concepts = join(config.wikiDir, 'concepts');
    const made = existsSync(concepts) ? readdirSync(concepts).map((f) => readWikiPage(join(concepts, f)).title) : [];
    expect(made.sort()).toEqual(links);
  });

  it('makes the page for C++ beside the page for C, whose file name is the same', async () => {
    const provider: LLMProvider = {
      name: 'stub',
      async chat() {
        return { content: 'It has classes.', model: 'stub', tokensUsed: { input: 0, output: 0 } };
      },
      async isAvailable() {
        return true;
      },
    };
    const config = getVaultConfig(root);
    const concepts = join(config.wikiDir, 'concepts');
    mkdirSync(concepts);
    writeWikiPage(join(concepts, 'c.md'), 'It has pointers.', { title: 'C', summary: 'A language' });
    writeWikiPage(join(config.wikiDir, 'notes.md'), 'We compared [[C]] with [[C++]].', { title: 'Notes', summary: 'On languages' });

    await improveWiki(config, provider, { threshold: 101, dryRun: false });

    const pages = readdirSync(concepts).map((f) => readWikiPage(join(concepts, f)));
    expect(pages.map((p) => p.title).sort()).toEqual(['C', 'C++']);
    expect(pages.find((p) => p.title === 'C')?.content.trim()).toBe('It has pointers.');
  });
});
