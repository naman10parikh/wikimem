import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncNotion } from '../src/core/sync/notion.js';

const text = (t: string) => ({ rich_text: [{ plain_text: t }] });

const NESTED: Record<string, unknown[]> = {
  p1: [
    { id: 'toggle1', type: 'toggle', has_children: true, toggle: text('Decisions') },
    { id: 'bullet1', type: 'bulleted_list_item', has_children: true, bulleted_list_item: text('Parent item') },
    { id: 'table1', type: 'table', has_children: true, table: {} },
    { id: 'sub1', type: 'child_page', has_children: true, child_page: { title: 'Sub page' } },
  ],
  toggle1: [{ id: 't2', type: 'paragraph', has_children: false, paragraph: text('We ship on Friday') }],
  bullet1: [{ id: 'b2', type: 'bulleted_list_item', has_children: false, bulleted_list_item: text('Child item') }],
  table1: [{ id: 'r1', type: 'table_row', has_children: false, table_row: { cells: [[{ plain_text: 'Owner' }], [{ plain_text: 'Ada' }]] } }],
  sub1: [{ id: 's2', type: 'paragraph', has_children: false, paragraph: text('Sub page text') }],
};

// 'locked1' has no entry here, so the fake API answers 404 for its children
const UNREADABLE: Record<string, unknown[]> = {
  p1: [
    { id: 'locked1', type: 'synced_block', has_children: true, synced_block: {} },
    { id: 'after1', type: 'paragraph', has_children: false, paragraph: text('Text after it') },
  ],
};

describe('syncNotion nested blocks', () => {
  let vault: string;
  let children: Record<string, unknown[]>;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-notion-nested-'));
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const parent = /\/blocks\/([^/]+)\/children/.exec(String(input))?.[1];
      const results = parent
        ? children[parent]
        : [{ id: 'p1', last_edited_time: '2026-01-01T00:00:00.000Z', properties: { Name: { type: 'title', title: [{ plain_text: 'Plan' }] } } }];
      if (!results) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify({ results, has_more: false, next_cursor: null }));
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(vault, { recursive: true, force: true });
  });

  function savedPage(): string {
    const day = readdirSync(join(vault, 'raw'))[0]!;
    const file = readdirSync(join(vault, 'raw', day))[0]!;
    return readFileSync(join(vault, 'raw', day, file), 'utf-8');
  }

  it('writes the text inside toggles, nested lists and tables', async () => {
    children = NESTED;
    const result = await syncNotion({ token: 'test', vaultRoot: vault });
    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(1);

    const md = savedPage();
    expect(md).toContain('<details><summary>Decisions</summary>\n\nWe ship on Friday\n\n</details>');
    expect(md).toContain('- Parent item\n\n    - Child item');
    expect(md).toContain('| Owner | Ada |');
    expect(md).not.toContain('Sub page text');
  });

  it('saves the rest of the page and reports a nested block it cannot read', async () => {
    children = UNREADABLE;
    const result = await syncNotion({ token: 'test', vaultRoot: vault });
    expect(result.filesWritten).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('locked1');
    expect(savedPage()).toContain('Text after it');
  });
});
