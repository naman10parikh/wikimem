import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncJira } from '../src/core/sync/jira.js';
import { syncLinear } from '../src/core/sync/linear.js';
import { readWikiPage } from '../src/core/vault.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-sync-quotes-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

function writtenFrontmatter(): Record<string, unknown> {
  const raw = join(root, 'raw');
  const file = readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)).map((f) => join(raw, day, f)))[0]!;
  return readWikiPage(file).frontmatter;
}

describe('front matter with an apostrophe', () => {
  it('stays readable for a Jira issue', async () => {
    const issue = {
      key: 'ENG-1', id: '1', self: 'https://example.com',
      fields: {
        summary: 'Old idea', status: { name: "Won't Do" }, issuetype: { name: 'Task' }, priority: null,
        assignee: { displayName: "Conor O'Brien" }, reporter: null, labels: ["customer's"], description: null,
        comment: { comments: [], total: 0 }, created: '2026-01-01T00:00:00Z', updated: '2026-01-01T00:00:00Z',
        project: { key: 'ENG', name: 'Engineering' },
      },
    };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ issues: [issue] })));

    await syncJira({ token: 't', vaultRoot: root, cloudId: 'c1' });

    expect(writtenFrontmatter()).toMatchObject({
      state: "Won't Do", assignee: "Conor O'Brien", labels: ["customer's"],
    });
  });

  it('stays readable for a Linear issue', async () => {
    const issue = {
      id: 'i1', title: 'Fix login', description: null, state: { name: 'Todo' }, assignee: { name: "Conor O'Brien" },
      labels: { nodes: [{ name: "customer's" }] }, priority: 0, priorityLabel: 'None',
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', url: 'https://example.com',
    };
    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({ data: { issues: { nodes: [issue] }, projects: { nodes: [] } } })),
    );

    await syncLinear({ token: 't', vaultRoot: root });

    expect(writtenFrontmatter()).toMatchObject({ assignee: "Conor O'Brien", labels: ["customer's"] });
  });
});
