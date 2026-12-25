import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { getGitDiff, getParsedDiff } from '../src/core/git.js';

describe('diff of the first commit', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-first-commit-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('shows every file as added', async () => {
    mkdirSync(join(root, 'wiki'));
    writeFileSync(join(root, 'wiki', 'index.md'), '# Index\n');
    const git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    await git.add('.');
    await git.commit('wiki: feat: initialize wikimem vault');
    const hash = (await git.revparse(['HEAD'])).trim();

    const { diff, stats } = await getGitDiff(root, hash);
    expect(diff).toContain('+# Index');
    expect(stats.map((s) => s.file)).toEqual(['wiki/index.md']);

    const parsed = await getParsedDiff(root, hash);
    expect(parsed.files.map((f) => [f.path, f.status])).toEqual([['wiki/index.md', 'added']]);
  });
});
