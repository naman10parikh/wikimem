import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteAllVaultData } from '../src/core/privacy.js';

// Folder permissions do not stop root, and Windows does not use them
const cannotLock = process.platform === 'win32' || process.getuid?.() === 0;

describe('deleteAllVaultData', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-delete-'));
  });

  afterEach(() => {
    chmodSync(join(root, 'raw'), 0o700);
    rmSync(root, { recursive: true, force: true });
  });

  it.skipIf(cannotLock)('says so when data is still on disk, and deletes the rest', () => {
    mkdirSync(join(root, 'raw'));
    writeFileSync(join(root, 'raw', 'private.md'), 'private', 'utf-8');
    writeFileSync(join(root, 'config.yaml'), 'provider: claude\n', 'utf-8');
    chmodSync(join(root, 'raw'), 0o500);

    expect(() => deleteAllVaultData(root)).toThrow(join(root, 'raw'));

    expect(existsSync(join(root, 'raw', 'private.md'))).toBe(true);
    expect(existsSync(join(root, 'config.yaml'))).toBe(false);
  });
});
