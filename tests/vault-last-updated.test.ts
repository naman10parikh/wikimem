import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getVaultConfig, getVaultStats } from '../src/core/vault.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-last-updated-'));
  mkdirSync(join(root, 'wiki'), { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function page(name: string, modified: string): void {
  const path = join(root, 'wiki', name);
  writeFileSync(path, `---\ntitle: ${name}\n---\n\nText.\n`, 'utf-8');
  utimesSync(path, new Date(modified), new Date(modified));
}

describe('getVaultStats lastUpdated', () => {
  it('is the day the newest page changed, not today', () => {
    page('old.md', '2019-05-01T12:00:00Z');
    page('newer.md', '2020-01-02T12:00:00Z');
    page('log.md', '2021-03-04T12:00:00Z');

    expect(getVaultStats(getVaultConfig(root)).lastUpdated).toBe('2020-01-02');
  });
});
