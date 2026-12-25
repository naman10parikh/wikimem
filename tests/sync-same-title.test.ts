import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncLinear } from '../src/core/sync/linear.js';
import { syncNotion } from '../src/core/sync/notion.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-same-title-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

function writtenFiles(): string[] {
  const raw = join(root, 'raw');
  return readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)));
}

describe('sync of items that share a title', () => {
  it('keeps every Notion page', async () => {
    const page = (id: string, title: string) => ({
      id,
      last_edited_time: '2026-01-01T00:00:00Z',
      properties: { Name: { type: 'title', title: [{ plain_text: title }] } },
    });
    const pages = [
      page('page-1', 'Meeting Notes'),
      page('page-2', 'Meeting Notes'),
      page('page-3', '\u4f1a\u8b70'),
      page('page-4', '\u8a08\u753b'),
    ];
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify({
        results: url.endsWith('/search') ? pages : [],
        has_more: false,
        next_cursor: null,
      })),
    );

    const result = await syncNotion({ token: 't', vaultRoot: root });

    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(4);
    expect(writtenFiles()).toHaveLength(4);
  });

  it('keeps every Linear issue and project', async () => {
    const issue = (id: string) => ({
      id, title: 'Fix login', description: id, state: { name: 'Todo' }, assignee: null,
      labels: { nodes: [] }, priority: 0, priorityLabel: 'None',
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', url: 'https://example.com',
    });
    const project = (id: string) => ({
      id, name: 'Launch', description: id, state: 'started', progress: 0,
      startDate: null, targetDate: null, lead: null, url: 'https://example.com',
    });
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const data = init.body.includes('projects(')
        ? { projects: { nodes: [project('p1'), project('p2')] } }
        : { issues: { nodes: [issue('i1'), issue('i2')] } };
      return new Response(JSON.stringify({ data }));
    });

    const result = await syncLinear({ token: 't', vaultRoot: root });

    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(4);
    expect(writtenFiles()).toHaveLength(4);
  });
});
