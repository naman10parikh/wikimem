import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { getFileAtCommit, migrateHistoryToGit } from '../src/core/git.js';
import { recordSnapshot } from '../src/core/history.js';
import { getVaultConfig, type VaultConfig } from '../src/core/vault.js';

describe('migrate history to git', () => {
  let root: string;
  let config: VaultConfig;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-migrate-'));
    config = getVaultConfig(root);
    mkdirSync(join(config.wikiDir, 'concepts'), { recursive: true });
    writeFileSync(config.indexPath, 'index v1');
    writeFileSync(join(config.wikiDir, 'top.md'), 'top v1');
    writeFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'rag v1');

    const git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('commits the pages of each snapshot and leaves the current pages as they were', async () => {
    recordSnapshot(config, 'manual', 'v1');
    writeFileSync(config.indexPath, 'index v2');
    writeFileSync(join(config.wikiDir, 'top.md'), 'top v2');
    writeFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'rag v2');
    writeFileSync(join(config.wikiDir, 'later.md'), 'made after the snapshot');

    const result = await migrateHistoryToGit(config);

    expect(result.migrated).toBe(1);
    expect(existsSync(join(config.wikiDir, 'top.md'))).toBe(true);
    expect(readFileSync(join(config.wikiDir, 'top.md'), 'utf-8')).toBe('top v2');
    expect(readFileSync(config.indexPath, 'utf-8')).toBe('index v2');
    expect(readFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'utf-8')).toBe('rag v2');
    expect(readFileSync(join(config.wikiDir, 'later.md'), 'utf-8')).toBe('made after the snapshot');

    expect(await getFileAtCommit(root, 'HEAD', 'wiki/top.md')).toBe('top v1');
    expect(await getFileAtCommit(root, 'HEAD', 'wiki/concepts/rag.md')).toBe('rag v1');
    expect(await getFileAtCommit(root, 'HEAD', 'wiki/later.md')).toBeNull();
  });

  it('keeps the current pages when two migrations are started together', async () => {
    recordSnapshot(config, 'manual', 'v1');
    writeFileSync(join(config.wikiDir, 'top.md'), 'top v2');

    await Promise.all([migrateHistoryToGit(config), migrateHistoryToGit(config)]);

    expect(readFileSync(join(config.wikiDir, 'top.md'), 'utf-8')).toBe('top v2');
  });
});
