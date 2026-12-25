import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getVaultConfig, getVaultStats } from '../src/core/vault.js';

describe('getVaultStats source count', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-sources-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw', '2026-01-05'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('counts source files, not date folders, metadata notes or dotfiles', () => {
    const config = getVaultConfig(root);
    const day = join(config.rawDir, '2026-01-05');
    writeFileSync(join(day, 'paper.txt'), 'a paper', 'utf-8');
    writeFileSync(join(day, 'paper.txt.meta.json'), '{}', 'utf-8');
    writeFileSync(join(day, '.DS_Store'), '', 'utf-8');
    writeFileSync(join(config.rawDir, 'loose.txt'), 'a loose note', 'utf-8');

    expect(getVaultStats(config).sourceCount).toBe(2);
  });
});
