import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getVaultConfig, getVaultStats } from '../src/core/vault.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-stats-'));
  mkdirSync(join(root, 'wiki'), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('getVaultStats with a page whose YAML is broken', () => {
  it('still counts the vault', () => {
    writeFileSync(join(root, 'wiki', 'good.md'), '---\ntitle: Good\n---\nthree words here [[Rust]]\n');
    writeFileSync(join(root, 'wiki', 'rust.md'), '---\ntitle: Rust: an intro\n---\nBody of the broken page\n');

    const stats = getVaultStats(getVaultConfig(root));
    expect(stats.pageCount).toBe(2);
    expect(stats.wordCount).toBe(4);
    expect(stats.wikilinks).toBe(1);
    expect(stats.orphanPages).toBe(1);
  });
});
