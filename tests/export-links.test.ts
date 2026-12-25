import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProgram } from '../src/cli/index.js';

interface Edge {
  source: string;
  target: string;
}

describe('wikimem export links', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-export-links-'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  function page(path: string, title: string, body: string): void {
    const file = join(root, 'wiki', path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, `---\ntitle: ${title}\n---\n\n${body}\n`);
  }

  async function exportEdges(): Promise<Edge[]> {
    const out = join(root, 'graph.json');
    await createProgram().parseAsync(['node', 'wikimem', 'export', '--vault', root, '--output', out]);
    const graph = JSON.parse(readFileSync(out, 'utf-8')) as { edges: Edge[] };
    return graph.edges.sort((a, b) => a.source.localeCompare(b.source));
  }

  it('points alias, heading, lower-case and file name links at the page they name', async () => {
    page('vs.md', 'Vector Search', 'See [[#History]].');
    page('alias.md', 'Alias', '[[Vector Search|vectors]]');
    page('file.md', 'File', '[[vs]]');
    page('heading.md', 'Heading', '[[Vector Search#History]]');
    page('lower.md', 'Lower', '[[vector search]] and [[Not Written]]');

    expect(await exportEdges()).toEqual([
      { source: 'Alias', target: 'Vector Search' },
      { source: 'File', target: 'Vector Search' },
      { source: 'Heading', target: 'Vector Search' },
      { source: 'Lower', target: 'Vector Search' },
      { source: 'Lower', target: 'Not Written' },
    ]);
  });

  it('prefers the page with that title over another page with that file name', async () => {
    page('entities/rust.md', 'Rust', 'A language.');
    page('sources/rust.md', 'Rust (book)', 'About [[Rust]].');

    expect(await exportEdges()).toEqual([{ source: 'Rust (book)', target: 'Rust' }]);
  });
});
