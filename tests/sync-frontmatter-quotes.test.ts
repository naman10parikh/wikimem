import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGitHub } from '../src/core/sync/github.js';
import { syncJira } from '../src/core/sync/jira.js';
import { syncLinear } from '../src/core/sync/linear.js';
import { syncNotion } from '../src/core/sync/notion.js';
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

/** The front matter of every saved file, by title */
function allFrontmatter(): Map<unknown, Record<string, unknown>> {
  const raw = join(root, 'raw');
  const files = (readdirSync(raw, { recursive: true }) as string[]).map((name) => join(raw, name)).filter((path) => statSync(path).isFile());
  return new Map(files.map((path) => readWikiPage(path).frontmatter).map((details) => [details['title'], details]));
}

describe('front matter with a backslash or a quote', () => {
  const user = { login: 'mia' };
  const times = { created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };

  it('reads back the same for a GitHub issue and pull request', async () => {
    const answers: Record<string, unknown> = {
      '/repos/mia/app': { full_name: 'mia/app', name: 'app', description: null, html_url: 'https://example.com', language: null,
        stargazers_count: 0, forks_count: 0, open_issues_count: 1, updated_at: times.updated_at, private: false, topics: [] },
      '/repos/mia/app/issues': [{ number: 1, title: 'Crash in C:\\new "folder"', body: null, html_url: 'https://example.com/1', state: 'open',
        labels: [{ name: 'says "no"' }, { name: 'a\\b' }], user, ...times }],
      '/repos/mia/app/pulls': [{ number: 2, title: 'Match \\d+ in paths\\', body: null, html_url: 'https://example.com/2', state: 'open',
        user, head: { ref: 'fix' }, base: { ref: 'main' }, ...times }],
    };
    vi.stubGlobal('fetch', async (url: string) => {
      const answer = answers[new URL(url).pathname];
      return new Response(JSON.stringify(answer ?? {}), { status: answer ? 200 : 404 });
    });

    expect((await syncGitHub({ token: 't', vaultRoot: root, repos: ['mia/app'] })).errors).toEqual([]);

    const saved = allFrontmatter();
    expect(saved.get('#1 Crash in C:\\new "folder"')).toMatchObject({ labels: ['says "no"', 'a\\b'], repo: 'mia/app' });
    expect(saved.get('PR #2 Match \\d+ in paths\\')).toMatchObject({ branch: 'fix -> main' });
  });

  it('reads back the same for a Notion page', async () => {
    const title = 'Move C:\\new to "D:\\"';
    const page = { id: 'p1', last_edited_time: '2026-01-01T00:00:00Z', properties: { Name: { type: 'title', title: [{ plain_text: title }] } } };
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(JSON.stringify({ results: url.endsWith('/search') ? [page] : [], has_more: false, next_cursor: null })));

    expect((await syncNotion({ token: 't', vaultRoot: root })).errors).toEqual([]);

    expect(allFrontmatter().get(title)).toMatchObject({ source: 'notion', notionId: 'p1' });
  });
});
