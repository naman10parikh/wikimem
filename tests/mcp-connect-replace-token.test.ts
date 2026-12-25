import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleConnect } from '../src/mcp-tools-extended.js';

describe('wikimem_connect with a provider that is already connected', () => {
  let root: string;
  let tokensPath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-connect-'));
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    tokensPath = join(root, '.wikimem', 'tokens.json');
    writeFileSync(tokensPath, JSON.stringify({ google: { access_token: 'old' }, slack: { access_token: 'keep' } }));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('stores a new token over the old one and keeps the other providers', async () => {
    const result = await handleConnect(root, { provider: 'google', credentials: { access_token: 'new' } }) as { connected?: boolean };
    expect(result.connected).toBe(true);
    const tokens = JSON.parse(readFileSync(tokensPath, 'utf-8')) as Record<string, { access_token: string }>;
    expect(tokens['google']!.access_token).toBe('new');
    expect(tokens['slack']!.access_token).toBe('keep');
  });

  it('still answers already connected when no token is passed', async () => {
    const result = await handleConnect(root, { provider: 'google' }) as { alreadyConnected?: boolean };
    expect(result.alreadyConnected).toBe(true);
    const tokens = JSON.parse(readFileSync(tokensPath, 'utf-8')) as Record<string, { access_token: string }>;
    expect(tokens['google']!.access_token).toBe('old');
  });
});
