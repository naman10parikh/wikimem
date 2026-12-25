import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordSnapshot, restoreSnapshot } from '../src/core/history.js';
import { getVaultConfig, type VaultConfig } from '../src/core/vault.js';

describe('history restore', () => {
  let root: string;
  let config: VaultConfig;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-history-'));
    config = getVaultConfig(root);
    mkdirSync(join(config.wikiDir, 'concepts'), { recursive: true });
    writeFileSync(config.indexPath, 'index v1');
    writeFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'rag v1');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('puts the pages back into wiki/ and leaves the vault root alone', () => {
    const snapshot = recordSnapshot(config, 'manual', 'v1');
    writeFileSync(config.indexPath, 'index v2');
    writeFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'rag v2');
    writeFileSync(join(config.wikiDir, 'later.md'), 'made after the snapshot');
    writeFileSync(join(config.wikiDir, 'diagram.png'), 'not a page');

    expect(restoreSnapshot(config, snapshot.id).restored).toBe(true);

    expect(readFileSync(config.indexPath, 'utf-8')).toBe('index v1');
    expect(readFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'utf-8')).toBe('rag v1');
    expect(existsSync(join(config.wikiDir, 'later.md'))).toBe(false);
    expect(existsSync(join(config.wikiDir, 'diagram.png'))).toBe(true);
    expect(existsSync(join(root, 'index.md'))).toBe(false);
    expect(existsSync(join(root, 'concepts'))).toBe(false);
    expect(existsSync(join(config.wikiDir, 'wiki'))).toBe(false);
  });

  it('changes nothing when the snapshot has lost a page', () => {
    const snapshot = recordSnapshot(config, 'manual', 'v1');
    rmSync(join(root, '.wikimem', 'history', 'snapshots', snapshot.id, 'concepts', 'rag.md'));
    writeFileSync(config.indexPath, 'index v2');

    expect(restoreSnapshot(config, snapshot.id).restored).toBe(false);
    expect(readFileSync(config.indexPath, 'utf-8')).toBe('index v2');
    expect(readFileSync(join(config.wikiDir, 'concepts', 'rag.md'), 'utf-8')).toBe('rag v1');
  });
});
