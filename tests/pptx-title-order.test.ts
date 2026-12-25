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

describe('pptx slide title', () => {
  it('holds only the title when another shape comes first', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-pptx-title-'));
    const file = join(dir, 'deck.pptx');
    const body = '<p:sp><p:txBody><a:p><a:r><a:t>Draft for review</a:t></a:r></a:p></p:txBody></p:sp>';
    const title = '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Roadmap</a:t></a:r></a:p></p:txBody></p:sp>';
    const zip = new AdmZip();
    zip.addFile('ppt/slides/slide1.xml', Buffer.from(body + title, 'utf-8'));
    zip.writeZip(file);

    const result = await processPptx(file);

    expect(result.content).toBe('## Slide 1: Roadmap\n\nDraft for review');
  });
});
