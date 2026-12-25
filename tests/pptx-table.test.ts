import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { processPptx } from '../src/processors/pptx.js';

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function row(...cells: string[]): string {
  const cellXml = cells.map((text) => `<a:tc><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`);
  return `<a:tr h="370840">${cellXml.join('')}</a:tr>`;
}

describe('pptx tables', () => {
  it('keeps the text of a table, one line per row', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-pptx-table-'));
    const file = join(dir, 'deck.pptx');
    const table = `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tblPr/>${row('Region', 'Revenue')}${row('North', '42')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const zip = new AdmZip();
    zip.addFile('ppt/slides/slide1.xml', Buffer.from(table, 'utf-8'));
    zip.writeZip(file);

    const result = await processPptx(file);

    expect(result.content).toContain('Region | Revenue\nNorth | 42');
    expect(result.content).not.toContain('No body text');
  });
});
