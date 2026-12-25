import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewJira, syncJira } from '../src/core/sync/jira.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-jira-pages-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

const allIssues = Array.from({ length: 130 }, (_, i) => ({
  key: `ENG-${i + 1}`,
  id: String(i + 1),
  self: 'https://example.com',
  fields: {
    summary: 'Task',
    status: { name: 'Open' },
    issuetype: { name: 'Task' },
    priority: null,
    assignee: null,
    reporter: null,
    labels: [],
    description: null,
    comment: { comments: [], total: 0 },
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    project: { key: 'ENG', name: 'Engineering' },
  },
}));

/** Jira Cloud as it is now: the old search is gone, the new one gives 100 issues a page at most */
async function fakeJira(input: string): Promise<Response> {
  const url = new URL(input);
  if (!url.pathname.endsWith('/search/jql')) return new Response('', { status: 410, statusText: 'Gone' });
  const from = Number(url.searchParams.get('nextPageToken') ?? 0);
  const to = from + Math.min(Number(url.searchParams.get('maxResults')), 100);
  return new Response(JSON.stringify({
    issues: allIssues.slice(from, to),
    ...(to < allIssues.length ? { nextPageToken: String(to) } : { isLast: true }),
  }));
}

describe('Jira issue search', () => {
  it('syncs every page up to maxItems', async () => {
    vi.stubGlobal('fetch', fakeJira);

    const result = await syncJira({ token: 't', vaultRoot: root, cloudId: 'c1', filters: { maxItems: 120 } });

    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(120);
    const raw = join(root, 'raw');
    expect(readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)))).toHaveLength(120);
  });

  it('previews the same issues and stops at the last page', async () => {
    vi.stubGlobal('fetch', fakeJira);

    const preview = await previewJira({ token: 't', vaultRoot: root, cloudId: 'c1', filters: { maxItems: 500 } });

    expect(preview.errors).toEqual([]);
    expect(preview.items).toHaveLength(130);
    expect(preview.totalItems).toBe(130);
  });
});
