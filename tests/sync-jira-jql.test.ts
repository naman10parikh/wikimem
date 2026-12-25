import { describe, it, expect, afterEach, vi } from 'vitest';
import { previewJira } from '../src/core/sync/jira.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Jira JQL', () => {
  it('puts ORDER BY after the conditions, not joined with AND', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ issues: [], total: 0, maxResults: 50, startAt: 0 }));
    });

    await previewJira({ token: 't', vaultRoot: '/unused', cloudId: 'c1' });
    await previewJira({
      token: 't',
      vaultRoot: '/unused',
      cloudId: 'c1',
      filters: { projectKeys: ['ENG'], since: '2026-01-02T00:00:00Z' },
    });

    const jql = urls.map((u) => new URL(u).searchParams.get('jql'));
    expect(jql).toEqual([
      'updated >= -7d ORDER BY updated DESC',
      'project IN ("ENG") AND updated >= "2026-01-02" ORDER BY updated DESC',
    ]);
  });
});
