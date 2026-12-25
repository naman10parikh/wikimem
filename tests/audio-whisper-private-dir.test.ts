import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processAudio } from '../src/processors/audio.js';

// Stands in for the whisper command: writes <source name>.txt into --output_dir
const FAKE_WHISPER = [
  '#!/bin/sh',
  'if [ "$1" = "--help" ]; then exit 0; fi',
  'src="$1"',
  'while [ $# -gt 0 ]; do',
  '  if [ "$1" = "--output_dir" ]; then out="$2"; fi',
  '  shift',
  'done',
  'name=$(basename "$src")',
  'printf "spoken words" > "$out/${name%.*}.txt"',
  '',
].join('\n');

describe('local whisper output', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-audio-test-'));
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

  it('leaves a file in the temp folder that shares the recording name alone', async () => {
    const notes = join(root, 'tmp', 'meeting.txt');
    writeFileSync(notes, 'my own notes');
    const recording = join(root, 'meeting.m4a');
    writeFileSync(recording, 'audio');

    const result = await processAudio(recording);

    expect(result.transcript).toBe('spoken words');
    expect(existsSync(notes)).toBe(true);
    expect(readFileSync(notes, 'utf-8')).toBe('my own notes');
  });
});
