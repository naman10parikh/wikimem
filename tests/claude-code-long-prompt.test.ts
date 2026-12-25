import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { runWithClaudeCode } from '../src/core/claude-code.js';

let binDir: string;
const originalPath = process.env['PATH'];

beforeEach(() => {
  binDir = mkdtempSync(join(tmpdir(), 'wikimem-fake-claude-'));
  // A stand-in CLI that answers with the number of bytes it was given on stdin
  writeFileSync(join(binDir, 'claude'), '#!/bin/sh\nwc -c\n', { mode: 0o755 });
  process.env['PATH'] = `${binDir}${delimiter}${originalPath ?? ''}`;
});

afterEach(() => {
  process.env['PATH'] = originalPath;
  rmSync(binDir, { recursive: true, force: true });
});

describe('runWithClaudeCode with a long prompt', () => {
  it('hands over a prompt larger than the command-line limit', async () => {
    const answer = await runWithClaudeCode('system', 'x'.repeat(2_000_000));
    expect(answer).toBe('2000000');
  });
});
