import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { autoCommit } from '../src/core/git.js';
import { ensureVaultGitignore } from '../src/core/privacy.js';

describe('autoCommit in a vault inside a larger repository', () => {
  let repo: string;
  let vault: string;
  let git: SimpleGit;

  beforeEach(async () => {
    repo = mkdtempSync(join(tmpdir(), 'wikimem-autocommit-'));
    vault = join(repo, 'notes');
    mkdirSync(join(vault, 'wiki'), { recursive: true });
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v1\n');
    ensureVaultGitignore(vault);
    git = simpleGit(repo);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    await git.add('.');
    await git.commit('first');
    writeFileSync(join(repo, 'app.txt'), 'half-done work\n');
    await git.add('app.txt');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('commits the vault and leaves other staged files staged', async () => {
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v2\n');
    writeFileSync(join(vault, 'wiki', 'new.md'), 'new\n');

    const result = await autoCommit(vault, 'manual', 'edit page');

    expect(result?.filesChanged).toBe(2);
    const committed = await git.raw(['show', '--name-only', '--format=', 'HEAD']);
    expect(committed.trim().split('\n').sort()).toEqual(['notes/wiki/new.md', 'notes/wiki/page.md']);
    const staged = await git.raw(['diff', '--cached', '--name-only']);
    expect(staged.trim()).toBe('app.txt');
  });

  it('keeps sources, settings and keys out, in a folder that has no .gitignore', async () => {
    rmSync(join(vault, '.gitignore'));
    for (const folder of ['raw', '.wikimem']) mkdirSync(join(vault, folder));
    for (const file of ['raw/letter.md', 'config.yaml', '.wikimem/tokens.json', 'wiki/new.md']) writeFileSync(join(vault, file), 'private');

    await autoCommit(vault, 'ingest', 'add 1 page');

    const committed = await git.raw(['show', '--name-only', '--format=', 'HEAD']);
    expect(committed.trim().split('\n')).toEqual(['notes/wiki/new.md']);
  });

  it('makes no commit when only files outside the vault changed', async () => {
    expect(await autoCommit(vault, 'manual', 'nothing here')).toBeNull();
    expect((await git.log()).total).toBe(1);
  });
});
