import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { getDiffSummary, getGitDiff, getParsedDiff } from '../src/core/git.js';

describe('git diff with an option in place of a commit', () => {
  let dir: string;
  let root: string;
  let target: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-diff-option-'));
    root = join(dir, 'vault');
    target = join(dir, 'mine.txt');
    writeFileSync(target, 'keep me');
    await simpleGit(dir).init(['vault']);
    const git = simpleGit(root);
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    writeFileSync(join(root, 'page.md'), 'v1\n');
    await git.add('.');
    await git.commit('wiki: first');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('refuses it and leaves the named file alone', async () => {
    await expect(getGitDiff(root, `--output=${target}`)).rejects.toThrow('Invalid commit');
    await expect(getParsedDiff(root, `--output=${target}`)).rejects.toThrow('Invalid commit');
    expect(readFileSync(target, 'utf-8')).toBe('keep me');
  });

  it('writes no file for a summary against an option', async () => {
    await simpleGit(root).checkoutLocalBranch('work');
    await getDiffSummary(root, `--output=${join(dir, 'new')}`);
    expect(readdirSync(dir).sort()).toEqual(['mine.txt', 'vault']);
  });

  it('still shows a real commit', async () => {
    expect((await getGitDiff(root, 'HEAD')).diff).toContain('+v1');
  });
});
