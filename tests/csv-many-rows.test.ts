import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processCsv } from '../src/processors/csv.js';

describe('processCsv on a large file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-csv-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('counts 300,000 rows without a stack overflow', { timeout: 30000 }, async () => {
    const file = join(root, 'export.csv');
    const rows = Array.from({ length: 300_000 }, (_, i) => `row${i},${i}`);
    writeFileSync(file, ['name,value', ...rows].join('\n'));

    const result = await processCsv(file);

    expect(result.rowCount).toBe(300_000);
    expect(result.columnCount).toBe(2);
  });
});
