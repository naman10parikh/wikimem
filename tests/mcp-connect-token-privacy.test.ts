import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleConnect } from '../src/mcp-tools-extended.js';

describe('wikimem_connect token file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-token-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('adds the token file to a .gitignore that lacks it', async () => {
    writeFileSync(join(root, '.gitignore'), 'node_modules/\n');
    await handleConnect(root, { provider: 'github', credentials: { access_token: 'test-token' } });
    const lines = readFileSync(join(root, '.gitignore'), 'utf-8').split('\n');
    expect(lines).toContain('node_modules/');
    expect(lines).toContain('.wikimem/tokens.json');
  });

  it.skipIf(process.platform === 'win32')('lets only the owner read the token file, also when it was open before', async () => {
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    const tokensPath = join(root, '.wikimem', 'tokens.json');
    writeFileSync(tokensPath, '{}', { mode: 0o644 });
    await handleConnect(root, { provider: 'github', credentials: { access_token: 'test-token' } });
    expect(statSync(tokensPath).mode & 0o777).toBe(0o600);
  });
});
