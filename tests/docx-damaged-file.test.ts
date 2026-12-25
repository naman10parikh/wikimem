import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { processDocx } from '../src/processors/docx.js';

describe('processDocx on a damaged file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-docx-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not return compressed bytes as text', async () => {
    const words = Array.from({ length: 300 }, (_, i) => createHash('sha256').update(String(i)).digest('hex'));
    const xml = `<w:document><w:body><w:p><w:r><w:t>${words.join(' ')}</w:t></w:r></w:p></w:body></w:document>`;
    const zip = new AdmZip();
    zip.addFile('word/document.xml', Buffer.from(xml, 'utf-8'));
    const whole = zip.toBuffer();
    const file = join(root, 'report.docx');
    writeFileSync(file, whole.subarray(0, Math.floor(whole.length / 2)));

    const result = await processDocx(file);

    expect(result.content).toBe('[Word document — no text content extracted from report.docx]');
  });

  it('still reads a plain text file that starts with the letters PK', async () => {
    const file = join(root, 'policy.doc');
    writeFileSync(file, 'PKI policy for all staff');

    const result = await processDocx(file);

    expect(result.content).toBe('PKI policy for all staff');
  });
});
