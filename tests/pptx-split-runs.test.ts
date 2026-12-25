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

function run(text: string): string {
  return `<a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r>`;
}

describe('pptx text runs', () => {
  it('does not add spaces inside a word that spans runs', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-pptx-runs-'));
    const file = join(dir, 'deck.pptx');
    const title = `<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p>${run('Road')}${run('map')}</a:p></p:txBody></p:sp>`;
    const body = `<p:sp><p:txBody><a:p>${run('Wiki')}${run('Mem')}${run(' made 1')}${run('.5M')}<a:br/>${run('in May')}</a:p></p:txBody></p:sp>`;
    const zip = new AdmZip();
    zip.addFile('ppt/slides/slide1.xml', Buffer.from(title + body, 'utf-8'));
    zip.writeZip(file);

    const result = await processPptx(file);

    expect(result.content).toContain('## Slide 1: Roadmap');
    expect(result.content).toContain('WikiMem made 1.5M in May');
  });
});
