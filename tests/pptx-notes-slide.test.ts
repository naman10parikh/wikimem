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

function shape(text: string): string {
  return `<p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

describe('pptx speaker notes', () => {
  it('attaches notes to the slide that links to them', async () => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-pptx-notes-'));
    const file = join(dir, 'deck.pptx');
    const zip = new AdmZip();
    const add = (name: string, xml: string): void => { zip.addFile(name, Buffer.from(xml, 'utf-8')); };
    add('ppt/slides/slide1.xml', shape('First body'));
    add('ppt/slides/slide2.xml', shape('Second body'));
    add('ppt/slides/_rels/slide1.xml.rels', '<Relationships><Relationship Id="rId1" Target="../slideLayouts/slideLayout1.xml"/></Relationships>');
    add('ppt/slides/_rels/slide2.xml.rels', '<Relationships><Relationship Id="rId2" Target="../notesSlides/notesSlide1.xml"/></Relationships>');
    add('ppt/notesSlides/notesSlide1.xml', shape('Remember the budget'));
    zip.writeZip(file);

    const result = await processPptx(file);
    const slides = result.content.split('\n\n---\n\n');

    expect(slides).toHaveLength(2);
    expect(slides[0]).not.toContain('Remember the budget');
    expect(slides[1]).toContain('Second body');
    expect(slides[1]).toContain('Remember the budget');
  });
});
