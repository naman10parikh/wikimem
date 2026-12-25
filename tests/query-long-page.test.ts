import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryWiki } from '../src/core/query.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import type { VaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

describe('queryWiki with a long page', () => {
  let root: string;
  let config: VaultConfig;
  let prompt: string;

  const provider: LLMProvider = {
    name: 'fake',
    chat: async (messages) => {
      prompt = messages[0]!.content;
      return { content: 'Answer.', model: 'fake', tokensUsed: { input: 0, output: 0 } };
    },
    isAvailable: async () => true,
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-query-long-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    config = getVaultConfig(root);
    prompt = '';
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('sends the model every page it reports as consulted', async () => {
    writeWikiPage(join(config.wikiDir, 'quokka-diet.md'), 'quokka diet '.repeat(3000), { title: 'Quokka diet' });
    writeWikiPage(join(config.wikiDir, 'notes.md'), 'The quokka lives on Rottnest Island.', { title: 'Notes' });

    const result = await queryWiki('quokka diet', config, provider, { fileBack: false });

    expect(result.sourcesConsulted).toEqual(['Quokka diet', 'Notes']);
    expect(prompt).toContain('The quokka lives on Rottnest Island.');
    expect(prompt.length).toBeLessThan(21000);
  });

  it('does not cut the best match short to fit many loosely related pages', async () => {
    writeWikiPage(
      join(config.wikiDir, 'quokka-diet.md'),
      `${'quokka diet '.repeat(800)}Its favourite leaf is the swamp peppermint.`,
      { title: 'Quokka diet' },
    );
    for (let n = 1; n <= 8; n++) {
      writeWikiPage(join(config.wikiDir, `other-${n}.md`), `A quokka. ${'filler '.repeat(700)}`, { title: `Other ${n}` });
    }

    await queryWiki('quokka diet', config, provider, { fileBack: false });

    expect(prompt).toContain('Its favourite leaf is the swamp peppermint.');
    for (let n = 1; n <= 8; n++) expect(prompt).toContain(`## Other ${n}\n`);
    expect(prompt.length).toBeLessThan(21000);
  });
});
