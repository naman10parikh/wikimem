import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processPdf } from '../src/processors/pdf.js';

// What pdf-parse returns for pages that are only images
vi.mock('pdf-parse/lib/pdf-parse.js', () => ({
  default: async () => ({ text: '\n\n\n\n', numpages: 2, info: {} }),
}));

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('scanned PDF', () => {
  it('says that no text was found', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-pdf-'));
    const file = join(dir, 'scan.pdf');
    writeFileSync(file, '%PDF-1.4');

    const result = await processPdf(file);

    expect(result.pageCount).toBe(2);
    expect(result.markdown).toContain('[No text found');
  });
});
