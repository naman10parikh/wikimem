import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { previewLinear, syncLinear } from '../src/core/sync/linear.js';
import type { SyncFilters } from '../src/core/sync/sync-filters.js';

let root: string;

const project = (id: string, name: string, updatedAt: string) => ({
  id, name, description: null, state: 'started', progress: 0,
  startDate: null, targetDate: null, updatedAt, lead: null, url: 'https://example.com',
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-linear-projects-'));
  const issue = {
    id: 'i1', title: 'Fix login', description: null, state: { name: 'Todo' }, assignee: null,
    labels: { nodes: [] }, priority: 0, priorityLabel: 'None',
    createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z', url: 'https://example.com',
  };
  const projects = [
    project('p1', 'Login rebuild', '2026-03-01T00:00:00Z'),
    project('p2', 'Login archive', '2025-01-01T00:00:00Z'),
    project('p3', 'Launch', '2026-03-01T00:00:00Z'),
  ];
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const data = init.body.includes('projects(') ? { projects: { nodes: projects } } : { issues: { nodes: [issue] } };
    return new Response(JSON.stringify({ data }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

async function previewAndSync(filters: SyncFilters): Promise<{ previewed: string[]; written: string[] }> {
  const preview = await previewLinear({ token: 't', vaultRoot: root, filters });
  const result = await syncLinear({ token: 't', vaultRoot: root, filters });
  expect([...preview.errors, ...result.errors]).toEqual([]);
  const raw = join(root, 'raw');
  const written = readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)));
  return { previewed: preview.items.map((i) => i.id).sort(), written: written.sort() };
}

describe('Linear project filters', () => {
  it('applies the date and the search word to projects, and previews them', async () => {
    const { previewed, written } = await previewAndSync({ query: 'login', since: '2026-01-01' });
    expect(previewed).toEqual(['i1', 'p1']);
    expect(written).toEqual(['linear-issue-fix-login-i1.md', 'linear-project-login-rebuild-p1.md']);
  });

  it('counts projects towards maxItems', async () => {
    const { previewed, written } = await previewAndSync({ maxItems: 1 });
    expect(previewed).toEqual(['i1']);
    expect(written).toEqual(['linear-issue-fix-login-i1.md']);
  });
});
