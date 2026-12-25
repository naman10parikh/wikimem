import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processAudio } from '../src/processors/audio.js';

// Stands in for the whisper command when it cannot read the file: a message, no output file, exit 0
const FAKE_WHISPER = [
  '#!/bin/sh',
  'if [ "$1" = "--help" ]; then exit 0; fi',
  'echo "Skipping $1 due to FileNotFoundError: ffmpeg"',
  'exit 0',
  '',
].join('\n');

describe('local whisper that skips the file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-audio-skip-test-'));
    mkdirSync(join(root, 'bin'));
    mkdirSync(join(root, 'tmp'));
    writeFileSync(join(root, 'bin', 'whisper'), FAKE_WHISPER, { mode: 0o755 });
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('DEEPGRAM_API_KEY', '');
    vi.stubEnv('PATH', `${join(root, 'bin')}:${process.env['PATH'] ?? ''}`);
    vi.stubEnv('TMPDIR', join(root, 'tmp'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it('fails instead of returning an empty transcript', async () => {
    const recording = join(root, 'call.m4a');
    writeFileSync(recording, 'not audio');

    await expect(processAudio(recording)).rejects.toThrow(/ffmpeg/);
  });
});
