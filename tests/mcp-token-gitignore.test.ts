import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureVaultGitignore } from '../src/core/privacy.js';

const SECRET_FILES = ['.wikimem/mcp-client-tokens.json', '.wikimem/oauth-secret', '.wikimem/webhook-id.txt', '.wikimem/automations.json'];

describe('ensureVaultGitignore and the MCP and webhook secrets', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-mcp-gitignore-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('ignores them in a new .gitignore', () => {
    ensureVaultGitignore(root);

    const lines = readFileSync(join(root, '.gitignore'), 'utf-8').split('\n');
    for (const file of SECRET_FILES) expect(lines).toContain(file);
  });

  it('adds them to a .gitignore that is already there', () => {
    writeFileSync(join(root, '.gitignore'), 'node_modules/\n', 'utf-8');

    ensureVaultGitignore(root);

    const lines = readFileSync(join(root, '.gitignore'), 'utf-8').split('\n');
    expect(lines).toContain('node_modules/');
    for (const file of SECRET_FILES) expect(lines).toContain(file);
  });
});
