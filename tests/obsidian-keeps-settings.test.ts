import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupObsidian } from '../src/core/obsidian.js';

describe('setupObsidian', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-obsidian-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the settings an Obsidian vault already has and adds the missing files', () => {
    const dir = join(root, '.obsidian');
    mkdirSync(dir);
    const mine = '{"attachmentFolderPath":"files"}';
    writeFileSync(join(dir, 'app.json'), mine, 'utf-8');

    setupObsidian(root);

    expect(readFileSync(join(dir, 'app.json'), 'utf-8')).toBe(mine);
    expect(existsSync(join(dir, 'graph.json'))).toBe(true);
    expect(existsSync(join(dir, 'appearance.json'))).toBe(true);
  });
});
