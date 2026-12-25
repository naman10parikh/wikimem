import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processXlsx } from '../src/processors/xlsx.js';

const XLSX = createRequire(import.meta.url)('xlsx');

describe('processXlsx with date cells', () => {
  it('writes dates as clear text and leaves other cells as shown', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wikimem-xlsx-'));
    try {
      const file = join(dir, 'invoices.xlsx');
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([
        ['Invoice', 'Due', 'Share'],
        ['A-1', { t: 'n', v: 45306, z: 'yyyy-mm-dd' }, { t: 'n', v: 0.5, z: '0%' }],
        // m/d/yy is format 14, Excel's default short date
        ['A-2', { t: 'n', v: 45385, z: 'm/d/yy' }, 7],
        ['A-3', { t: 'n', v: 45306, z: 'dd/mm/yyyy' }, 8],
      ]);
      XLSX.utils.book_append_sheet(book, sheet, 'Invoices');
      writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));

      const result = await processXlsx(file);

      expect(result.content).toContain('| A-1 | 2024-01-15 | 50% |');
      expect(result.content).toContain('| A-2 | 2024-04-03 | 7 |');
      expect(result.content).toContain('| A-3 | 15/01/2024 | 8 |');
      expect(result.content).not.toContain('GMT');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
