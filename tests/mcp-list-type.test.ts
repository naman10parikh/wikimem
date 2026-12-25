import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runWikimemTool } from '../src/mcp-server.js';
import { writeWikiPage } from '../src/core/vault.js';

describe('wikimem_list type filter', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-mcp-list-'));
    // ingest writes the plural type, query --file and improve write the singular one
    writeWikiPage(join(vault, 'wiki', 'syntheses', 'filed.md'), 'An answer.', { title: 'Filed answer', type: 'synthesis' });
    writeWikiPage(join(vault, 'wiki', 'syntheses', 'ingested.md'), 'An analysis.', { title: 'Ingested analysis', type: 'syntheses' });
    writeWikiPage(join(vault, 'wiki', 'concepts', 'idea.md'), 'An idea.', { title: 'Idea', type: 'concept' });
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
  });

  it('finds pages with the singular and the plural type', async () => {
    const titles = async (type: string): Promise<string[]> => {
      const result = await runWikimemTool('wikimem_list', { type }, vault) as { pages: Array<{ title: string }> };
      return result.pages.map((p) => p.title).sort();
    };
    expect(await titles('syntheses')).toEqual(['Filed answer', 'Ingested analysis']);
    expect(await titles('synthesis')).toEqual(['Filed answer', 'Ingested analysis']);
    expect(await titles('concepts')).toEqual(['Idea']);
  });
});
