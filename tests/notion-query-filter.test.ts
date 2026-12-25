import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewNotion, syncNotion } from '../src/core/sync/notion.js';

describe('Notion query filter', () => {
  let vault: string;
  let searches: Array<Record<string, unknown>>;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-notion-query-'));
    searches = [];
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: { body?: string }) => {
      if (String(input).endsWith('/search')) searches.push(JSON.parse(init?.body ?? '{}') as Record<string, unknown>);
      return new Response(JSON.stringify({ results: [], has_more: false, next_cursor: null }));
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(vault, { recursive: true, force: true });
  });

  it('sends the query to Notion search on sync and on preview', async () => {
    const options = { token: 'test', vaultRoot: vault, filters: { query: 'roadmap' } };
    await syncNotion(options);
    await previewNotion(options);
    expect(searches.map((s) => s['query'])).toEqual(['roadmap', 'roadmap']);
  });

  it('sends no query when none is given', async () => {
    await syncNotion({ token: 'test', vaultRoot: vault });
    expect(searches).toHaveLength(1);
    expect(searches[0]).not.toHaveProperty('query');
  });
});
