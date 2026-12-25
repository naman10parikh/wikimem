import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processXlsx } from '../src/processors/xlsx.js';

const XLSX = createRequire(import.meta.url)('xlsx');

describe('processXlsx with a very large sheet', () => {
  it('keeps the first rows and says how many were cut', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wikimem-xlsx-'));
    try {
      const file = join(dir, 'large.xlsx');
      const rows = Array.from({ length: 200_000 }, (_, i) => [i + 1]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Data');
      writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }));

      const result = await processXlsx(file);

      expect(result.content).not.toContain('no data extracted');
      expect(result.content).toContain('| 100 |');
      expect(result.content).toContain('and 199900 more rows (truncated)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
