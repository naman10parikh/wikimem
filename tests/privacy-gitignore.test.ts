import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureVaultGitignore } from '../src/core/privacy.js';

describe('ensureVaultGitignore', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gitignore-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('adds an entry that only appears inside a longer path or a comment', () => {
    const path = join(root, '.gitignore');
    writeFileSync(path, '# raw/ holds the sources\napp/config.yaml\n', 'utf-8');

    ensureVaultGitignore(root);

    const lines = readFileSync(path, 'utf-8').split('\n');
    expect(lines).toContain('config.yaml');
    expect(lines).toContain('raw/');
    expect(lines).toContain('app/config.yaml');
  });

  it('does not add the entries a second time', () => {
    const path = join(root, '.gitignore');
    writeFileSync(path, 'node_modules/\n', 'utf-8');

    ensureVaultGitignore(root);
    const once = readFileSync(path, 'utf-8');
    ensureVaultGitignore(root);

    expect(readFileSync(path, 'utf-8')).toBe(once);
  });
});
