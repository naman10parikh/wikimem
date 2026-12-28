import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { createBranch, getBranches, restoreToCommit, switchBranch } from '../src/core/git.js';

describe('switchBranch', () => {
  let root: string;
  let page: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-switch-'));
    page = join(root, 'wiki', 'page.md');
    mkdirSync(join(root, 'wiki'));
    writeFileSync(page, 'v1\n');
    const git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    await git.add('.');
    await git.commit('wiki: first');
    await git.raw(['branch', 'other']);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['wiki', '.', '-f'])('keeps uncommitted edits when the name is %s and not a branch', async (name) => {
    writeFileSync(page, 'my edit\n');

    expect((await switchBranch(root, name)).switched).toBe(false);
    expect(readFileSync(page, 'utf-8')).toBe('my edit\n');
  });

  it('deletes no branch and discards no edit when a name or a commit is an option', async () => {
    writeFileSync(page, 'my edit\n');

    expect((await createBranch(root, '-D', 'other')).created).toBe(false);
    expect((await createBranch(root, 'other', '-D')).created).toBe(false);
    expect((await getBranches(root)).all).toContain('other');
    expect((await restoreToCommit(root, '-f')).restored).toBe(false);
    expect(readFileSync(page, 'utf-8')).toBe('my edit\n');
  });

  it('still switches to a real branch', async () => {
    expect((await switchBranch(root, 'other')).switched).toBe(true);
    expect((await getBranches(root)).current).toBe('other');
  });
});
