import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleConnect } from '../src/mcp-tools-extended.js';

interface Steps { oauthUrl: string; instructions: string[] }

describe('wikimem_connect sign-in steps', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-steps-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['github', 'github'],
    ['gmail', 'google'],
    ['gdrive', 'google'],
  ])('points %s at the sign-in route of a default server', async (provider, route) => {
    const result = await handleConnect(root, { provider }) as Steps;
    expect(result.oauthUrl).toBe(`http://localhost:3141/api/auth/start/${route}`);
    const steps = result.instructions.join('\n');
    expect(steps).toContain('http://localhost:3141');
    expect(steps).not.toContain('3456');
    expect(steps).not.toContain('`wikimem connect '); // no such command
  });
});
