import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { migrateHistoryToGit } from '../src/core/git.js';
import { recordSnapshot } from '../src/core/history.js';
import { getVaultConfig, type VaultConfig } from '../src/core/vault.js';

describe('migrateHistoryToGit run twice', () => {
  let root: string;
  let config: VaultConfig;
  let git: SimpleGit;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-migrate-twice-'));
    config = getVaultConfig(root);
    mkdirSync(config.wikiDir, { recursive: true });
    writeFileSync(join(root, '.gitignore'), '.wikimem/\n');
    git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    writeFileSync(config.indexPath, 'v1');
    recordSnapshot(config, 'manual', 'one');
    writeFileSync(config.indexPath, 'v2');
    recordSnapshot(config, 'manual', 'two');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('commits each snapshot once and still picks up a new one', async () => {
    expect((await migrateHistoryToGit(config)).migrated).toBe(2);

    const again = await migrateHistoryToGit(config);
    expect(again.migrated).toBe(0);
    expect(again.skipped).toBe(2);
    expect((await git.log()).total).toBe(2);

    writeFileSync(config.indexPath, 'v3');
    recordSnapshot(config, 'manual', 'three');
    expect((await migrateHistoryToGit(config)).migrated).toBe(1);
    expect((await git.log()).all.map((c) => c.message)[0]).toBe('wiki: manual: three');
    expect(readFileSync(config.indexPath, 'utf-8')).toBe('v3');
  });
});
