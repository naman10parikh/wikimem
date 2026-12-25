import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerOpenCommand } from '../src/cli/commands/open.js';

const { execMock } = vi.hoisted(() => ({ execMock: vi.fn() }));
vi.mock('node:child_process', () => ({ exec: execMock }));

const TITLE = 'Retrieval-Augmented Generation';
let root = '';

/** Runs the web app's own init() at a path, with stubs, and reports what it asked for and opened. */
async function startAppAt(pathname: string): Promise<{ asked: string[]; opened: string[] }> {
  const html = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');
  const source = /async function init\(\) \{[\s\S]*?\n {6}\}/.exec(html)![0];
  const asked: string[] = [];
  const opened: string[] = [];
  const stubs: Record<string, unknown> = {
    connectPipelineSSE: () => undefined,
    loadHome: async () => undefined,
    loadTree: async () => undefined,
    loadGitBadge: () => undefined,
    showView: () => undefined,
    showToast: () => undefined,
    api: async (path: string) => {
      asked.push(path);
      return { title: TITLE };
    },
    openPage: async (title: string) => {
      opened.push(title);
    },
    location: { pathname },
  };
  await new Function(...Object.keys(stubs), `${source}\nreturn init();`)(...Object.values(stubs));
  return { asked, opened };
}

describe('open command', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-open-'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    execMock.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('leads to the page, not to the home screen', async () => {
    const program = new Command();
    registerOpenCommand(program);
    await program.parseAsync(['open', TITLE, '--vault', root], { from: 'user' });
    const url = new URL(/"(.+)"/.exec(String(execMock.mock.calls[0]![0]))![1]!);

    const { asked, opened } = await startAppAt(url.pathname);

    expect(asked).toEqual([`/api/pages/${encodeURIComponent(TITLE)}`]);
    expect(opened).toEqual([TITLE]);
  });

  it('stays on the home screen at the root address', async () => {
    expect((await startAppAt('/')).opened).toEqual([]);
  });
});
