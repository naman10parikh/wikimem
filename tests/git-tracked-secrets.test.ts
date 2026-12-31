import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { autoCommit, initGitRepo, submitForReview, trackedSecrets } from '../src/core/git.js';
import { ensureVaultGitignore } from '../src/core/privacy.js';
import { getVaultConfig } from '../src/core/vault.js';

describe('keys that an older version already put under git', () => {
  let vault: string;
  let git: SimpleGit;

  beforeEach(async () => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-tracked-key-'));
    for (const folder of ['wiki', '.wikimem']) mkdirSync(join(vault, folder));
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v1\n');
    writeFileSync(join(vault, '.wikimem', 'tokens.json'), 'first token');
    git = simpleGit(vault);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    await git.add('.');
    await git.commit('first');
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v2\n');
    writeFileSync(join(vault, '.wikimem', 'tokens.json'), 'fresh token');
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
  });

  const committed = (file: string) => git.raw(['show', `HEAD:${file}`]);

  it('stay out of an auto-commit', async () => {
    await autoCommit(vault, 'ingest', 'add 1 page');

    expect(await committed('wiki/page.md')).toBe('v2\n');
    expect(await committed('.wikimem/tokens.json')).toBe('first token');
  });

  it('cause no commit when nothing else changed', async () => {
    await autoCommit(vault, 'ingest', 'add 1 page');
    writeFileSync(join(vault, '.wikimem', 'tokens.json'), 'fresher token');

    expect(await autoCommit(vault, 'ingest', 'nothing new')).toBeNull();
  });

  it('stay out of a branch sent for review', async () => {
    await submitForReview(vault, 'my pages');

    expect(await committed('wiki/page.md')).toBe('v2\n');
    expect(await committed('.wikimem/tokens.json')).toBe('first token');
  });

  it('are named, so that serve can say which keys to replace', async () => {
    expect(await trackedSecrets(vault)).toEqual(['.wikimem/tokens.json']);
  });
});

describe('a vault that is not under git yet', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-new-git-'));
    for (const folder of ['wiki', '.wikimem']) mkdirSync(join(vault, folder));
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v1\n');
    writeFileSync(join(vault, '.wikimem', 'tokens.json'), 'a token');
    for (const who of ['AUTHOR', 'COMMITTER']) {
      vi.stubEnv(`GIT_${who}_NAME`, 'Test');
      vi.stubEnv(`GIT_${who}_EMAIL`, 'test@example.com');
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(vault, { recursive: true, force: true });
  });

  it('gets a first commit without its keys', async () => {
    await initGitRepo(getVaultConfig(vault));

    // The name comes from the environment, as in a container without a git config
    expect(await simpleGit(vault).raw(['log', '-1', '--format=%an <%ae>'])).toBe('Test <test@example.com>\n');
    const files = (await simpleGit(vault).raw(['ls-files'])).split('\n');
    expect(files).toContain('wiki/page.md');
    expect(files).not.toContain('.wikimem/tokens.json');
  });

  it('sends no key for review when its .gitignore names none', async () => {
    const git = simpleGit(vault, { allowEnvironment: Object.keys(process.env) });
    await git.init();
    await git.add('wiki');
    await git.commit('first');
    writeFileSync(join(vault, 'wiki', 'page.md'), 'v2\n');

    await submitForReview(vault, 'my pages');

    const files = (await git.raw(['ls-files'])).split('\n');
    expect(files).not.toContain('.wikimem/tokens.json');
    expect(await git.raw(['show', 'HEAD:wiki/page.md'])).toBe('v2\n');
  });
});

describe('the list of connectors, whose addresses may hold a token', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-connector-list-'));
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
  });

  it('is ignored in a new .gitignore and in one that is already there', () => {
    const lines = () => readFileSync(join(vault, '.gitignore'), 'utf-8').split('\n');
    ensureVaultGitignore(vault);
    expect(lines()).toContain('.wikimem-connectors.json');

    writeFileSync(join(vault, '.gitignore'), '.wikimem/\n', 'utf-8');
    ensureVaultGitignore(vault);
    expect(lines()).toContain('.wikimem-connectors.json');
  });
});
