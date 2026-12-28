import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../src/web/server.js';

const PORT = 19882;
const BASE = `http://127.0.0.1:${PORT}`;

function makeRepo(dir: string, text: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'README.md'), text);
  const git = (...args: string[]): void => {
    execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  };
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  return dir;
}

async function addRepo(url: string): Promise<{ path: string; name: string }> {
  const res = await fetch(`${BASE}/api/connectors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'git-repo', url }),
  });
  return ((await res.json()) as { connector: { path: string; name: string } }).connector;
}

describe('two repositories with the same name', () => {
  let root: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-repo-names-'));
    mkdirSync(join(root, 'vault'));
    createServer(join(root, 'vault'), PORT);
    await vi.waitFor(() => fetch(`${BASE}/api/status`), { timeout: 5000 });
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('gives each connector the files of its own repository', async () => {
    const first = await addRepo(makeRepo(join(root, 'a', 'docs'), 'docs of a'));
    const second = await addRepo(makeRepo(join(root, 'b', 'docs'), 'docs of b'));

    expect(readFileSync(join(first.path, 'README.md'), 'utf-8')).toBe('docs of a');
    expect(readFileSync(join(second.path, 'README.md'), 'utf-8')).toBe('docs of b');
    expect(second.name).toBe('docs');
  });

  it('refuses an address that git would read as an option', async () => {
    const res = await fetch(`${BASE}/api/connectors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'git-repo', url: '-h' }),
    });
    expect(((await res.json()) as { error: string }).error).toBe('Invalid repository address: -h');
  });
});
