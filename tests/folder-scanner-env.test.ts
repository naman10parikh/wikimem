import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { scanFolder } from '../src/core/folder-scanner.js';

describe('scanFolder and .env files', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'wikimem-scan-env-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('never returns a .env file', () => {
    writeFileSync(join(folder, '.env'), 'NAME=value');
    writeFileSync(join(folder, 'prod.env'), 'NAME=value');
    writeFileSync(join(folder, 'notes.md'), 'notes');

    const scan = scanFolder(folder);

    expect(scan.files.map((f) => basename(f))).toEqual(['notes.md']);
    expect(scan.summary.total).toBe(1);
  });
});
