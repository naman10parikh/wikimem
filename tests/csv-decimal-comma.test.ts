import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processCsv } from '../src/processors/csv.js';

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('csv delimiter detection', () => {
  it('keeps decimal commas inside a semicolon file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-csv-'));
    const file = join(dir, 'prices.csv');
    writeFileSync(file, 'a;b;c\n' + '1,5;2,5;3,5\n'.repeat(5), 'utf-8');

    const result = await processCsv(file);

    expect(result.columnCount).toBe(3);
    expect(result.rowCount).toBe(5);
    expect(result.content).toContain('| a | b | c |');
    expect(result.content).toContain('| 1,5 | 2,5 | 3,5 |');
  });

  it('is not misled by a comma in a title line', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-csv-'));
    const file = join(dir, 'report.csv');
    writeFileSync(file, 'Sales report, Q1 2026\na;b;c\n1;2;3\n4;5;6\n', 'utf-8');

    const result = await processCsv(file);

    expect(result.columnCount).toBe(3);
    expect(result.content).toContain('| 1 | 2 | 3 |');
  });
});
