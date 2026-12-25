import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processDocx } from '../src/processors/docx.js';

// The HTML mammoth writes for a line break, a Heading 4, a nested list and escaped characters
const HTML =
  '<p>12 High St<br />London</p>' +
  '<h4>Scope</h4><p>R&amp;D &lt; 5% and &amp;lt; stays</p>' +
  '<ul><li>Fruit<ul><li>Apple</li><li>Pear</li></ul></li><li>Bread</li></ul>';

vi.mock('mammoth', () => ({
  convertToHtml: async () => ({ value: HTML, messages: [] }),
}));

describe('processDocx text', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-docx-text-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps words apart and characters as typed', async () => {
    const file = join(root, 'plan.docx');
    writeFileSync(file, 'the mock stands in for the content');

    const lines = (await processDocx(file)).content.split('\n').filter((line) => line.trim() !== '');

    expect(lines).toEqual([
      '12 High St',
      'London',
      '#### Scope',
      'R&D < 5% and &lt; stays',
      '- Fruit',
      '- Apple',
      '- Pear',
      '- Bread',
    ]);
  });
});
