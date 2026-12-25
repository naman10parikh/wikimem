import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getVaultConfig, getVaultStats, readWikiPage } from '../src/core/vault.js';

describe('page titles that YAML does not read as text', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-title-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, 'raw'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reads a number and a date title as text, and counts the vault', () => {
    const config = getVaultConfig(root);
    const book = join(config.wikiDir, 'book.md');
    const daily = join(config.wikiDir, 'daily.md');
    writeFileSync(book, '---\ntitle: 1984\n---\n\nRead on [[2026-01-05]].\n', 'utf-8');
    writeFileSync(daily, '---\ntitle: 2026-01-05\n---\n\nStarted [[1984]].\n', 'utf-8');

    expect(readWikiPage(book).title).toBe('1984');
    expect(readWikiPage(daily).title).toBe('2026-01-05');

    const stats = getVaultStats(config);
    expect(stats.pageCount).toBe(2);
    expect(stats.orphanPages).toBe(0);
  });
});
