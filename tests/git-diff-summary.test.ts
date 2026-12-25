import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { getDiffSummary } from '../src/core/git.js';

describe('getDiffSummary', () => {
  let root: string;
  let git: SimpleGit;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-diff-summary-'));
    git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    writeFileSync(join(root, 'grown.md'), 'grown one\ngrown two\n');
    writeFileSync(join(root, 'cut.md'), 'cut one\ncut two\n');
    writeFileSync(join(root, 'gone.md'), 'something else entirely\n');
    await git.add('.');
    await git.commit('first');
    await git.raw(['branch', '-M', 'main']);
    await git.checkoutLocalBranch('wiki/session');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('calls a page added or deleted only when it was', async () => {
    writeFileSync(join(root, 'grown.md'), 'grown one\ngrown two\ngrown three\n');
    writeFileSync(join(root, 'cut.md'), 'cut one\n');
    rmSync(join(root, 'gone.md'));
    writeFileSync(join(root, 'new.md'), 'a page about another topic\n');
    await git.add('.');
    await git.commit('second');

    expect(await getDiffSummary(root, 'main')).toEqual({
      filesAdded: ['new.md'],
      filesModified: ['cut.md', 'grown.md'],
      filesDeleted: ['gone.md'],
      totalAdditions: 2,
      totalDeletions: 2,
    });
  });
});
