import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isAlreadyIngested } from '../src/core/ingest.js';

describe('isAlreadyIngested with one name in two folders', () => {
  let root: string;
  let logPath: string;
  let first: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-same-name-'));
    for (const dir of ['a', 'b', 'copy', 'wiki', join('raw', '2026-01-05')]) {
      mkdirSync(join(root, dir), { recursive: true });
    }
    first = join(root, 'a', 'README.md');
    writeFileSync(first, 'About project A');
    logPath = join(root, 'wiki', 'log.md');
    writeFileSync(
      logPath,
      `# Wiki Log\n\n## [2026-01-05 10:00] ingest | README\n\nProcessed ${first}. Created/updated 2 pages.\n`,
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('skips the ingested file and its copy, not another file with the same name', () => {
    const second = join(root, 'b', 'README.md');
    const copy = join(root, 'copy', 'README.md');
    writeFileSync(second, 'About project B');
    writeFileSync(copy, 'About project A');

    expect(isAlreadyIngested(logPath, first)).toBe(true);
    expect(isAlreadyIngested(logPath, copy)).toBe(true);
    expect(isAlreadyIngested(logPath, second)).toBe(false);
  });

  it('still skips the copy saved in raw/ after the original is edited', () => {
    const saved = join(root, 'raw', '2026-01-05', 'README.md');
    writeFileSync(saved, 'About project A');
    writeFileSync(first, 'About project A, second edition');

    expect(isAlreadyIngested(logPath, saved)).toBe(true);
  });
});
