import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { runWithClaudeCode } from '../src/core/claude-code.js';

// A stand-in for the CLI that sends the two bytes of the last letter in separate chunks
const FAKE_CLAUDE = `#!/usr/bin/env node
const bytes = Buffer.from('caf\\u00e9', 'utf-8');
process.stdout.write(bytes.subarray(0, 4));
setTimeout(() => process.stdout.write(bytes.subarray(4)), 300);
`;

describe('Claude Code CLI output', () => {
  let bin: string;
  const oldPath = process.env['PATH'];

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), 'wikimem-claude-'));
    writeFileSync(join(bin, 'claude'), FAKE_CLAUDE, { mode: 0o755 });
    process.env['PATH'] = `${bin}${delimiter}${oldPath ?? ''}`;
  });

  afterEach(() => {
    process.env['PATH'] = oldPath;
    rmSync(bin, { recursive: true, force: true });
  });

  it('keeps a character that is split between two chunks', async () => {
    expect(await runWithClaudeCode('', 'hello')).toBe('caf\u00e9');
  });
});
