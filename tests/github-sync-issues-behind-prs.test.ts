import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { syncGitHub } from '../src/core/sync/github.js';
import { collectFiles } from '../src/core/ingest.js';

const REPO = {
  full_name: 'acme/app', name: 'app', description: null, html_url: 'https://github.com/acme/app',
  language: null, stargazers_count: 0, forks_count: 0, open_issues_count: 23,
  updated_at: '2026-01-01T00:00:00Z', private: false, topics: [],
};

function issue(number: number, isPr: boolean): Record<string, unknown> {
  return {
    number, title: `Item ${number}`, body: 'text', html_url: `https://github.com/acme/app/issues/${number}`,
    state: 'open', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    labels: [], user: { login: 'someone' }, ...(isPr ? { pull_request: {} } : {}),
  };
}

describe('GitHub sync with many open pull requests', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-github-issues-'));
    // 20 pull requests were updated most recently, then 3 issues
    const items = [
      ...Array.from({ length: 20 }, (_, i) => issue(100 + i, true)),
      ...[1, 2, 3].map((n) => issue(n, false)),
    ];
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input);
      if (url.pathname === '/user/repos') return new Response(JSON.stringify([REPO]));
      if (url.pathname.endsWith('/readme')) return new Response('{}', { status: 404 });
      if (url.pathname.endsWith('/issues')) {
        return new Response(JSON.stringify(items.slice(0, Number(url.searchParams.get('per_page')))));
      }
      return new Response('[]');
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  const issueFiles = (): string[] =>
    collectFiles(join(root, 'raw'), true).filter((f) => /issue-\d+\.md$/.test(basename(f)));

  it('still writes the issues', async () => {
    await syncGitHub({ token: 'test', vaultRoot: root });
    expect(issueFiles()).toHaveLength(3);
  });

  it('keeps to maxIssuesPerRepo', async () => {
    await syncGitHub({ token: 'test', vaultRoot: root, maxIssuesPerRepo: 2 });
    expect(issueFiles()).toHaveLength(2);
  });
});
