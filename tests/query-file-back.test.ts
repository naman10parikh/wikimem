import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryWiki } from '../src/core/query.js';
import { getVaultConfig } from '../src/core/vault.js';
import type { LLMProvider } from '../src/providers/types.js';

function answering(content: string): LLMProvider {
  return {
    name: 'fake',
    chat: async () => ({ content, model: 'fake', tokensUsed: { input: 0, output: 0 } }),
    isAvailable: async () => true,
  };
}

describe('queryWiki fileBack', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-query-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  async function file(question: string, answer: string): Promise<string> {
    const result = await queryWiki(question, getVaultConfig(root), answering(answer), { fileBack: true });
    return result.filedAs!;
  }

  it('keeps both answers when two questions share their first 50 characters', async () => {
    const start = 'What are the main differences between the Anthropic approach to ';
    const first = await file(`${start}safety?`, 'Answer about safety.');
    const second = await file(`${start}pricing?`, 'Answer about pricing.');

    expect(second).not.toBe(first);
    expect(readFileSync(first, 'utf-8')).toContain('Answer about safety.');
    expect(readFileSync(second, 'utf-8')).toContain('Answer about pricing.');
  });

  it('keeps both answers when the questions have no Latin letters', async () => {
    const first = await file('\u4ec0\u4e48\u662f\u6ce8\u610f\u529b', 'First answer.');
    const second = await file('\u4ec0\u4e48\u662f\u8bb0\u5fc6', 'Second answer.');

    expect(second).not.toBe(first);
    expect(readFileSync(first, 'utf-8')).toContain('First answer.');
  });

  it('still updates the same page when the same question is asked again', async () => {
    const first = await file('What is attention?', 'Old answer.');
    const second = await file('What is attention?', 'New answer.');

    expect(second).toBe(first);
    expect(readdirSync(join(root, 'wiki', 'syntheses'))).toHaveLength(1);
    expect(readFileSync(first, 'utf-8')).toContain('New answer.');
  });
});
