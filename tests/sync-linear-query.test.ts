import { describe, it, expect, afterEach, vi } from 'vitest';
import { previewLinear } from '../src/core/sync/linear.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const issue = (id: string, title: string) => ({
  id, title, description: null, state: { name: 'Todo' }, assignee: null,
  labels: { nodes: [] }, priority: 0, priorityLabel: 'None',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', url: 'https://example.com',
});

describe('Linear search', () => {
  it('finds a match that is older than the newest issues', async () => {
    const newest = Array.from({ length: 10 }, (_, i) => issue(`new-${i}`, `Other work ${i}`));
    const queries: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const { query } = JSON.parse(init.body) as { query: string };
      queries.push(query);
      const nodes = query.includes('containsIgnoreCase') ? [issue('old-1', 'Fix "billing" page')] : newest;
      return new Response(JSON.stringify({ data: { issues: { nodes }, projects: { nodes: [] } } }));
    });

    const preview = await previewLinear({
      token: 't', vaultRoot: '/unused', filters: { query: '"billing"', maxItems: 10 },
    });

    expect(preview.errors).toEqual([]);
    expect(preview.items.map((i) => i.id)).toEqual(['old-1']);
    expect(queries[0]).toContain('title: { containsIgnoreCase: "\\"billing\\"" }');
  });
});
