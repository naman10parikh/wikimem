/** Buttons of the web app that did nothing or opened the wrong thing. The page's own functions run here with small stand-ins. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/web/server.js';

const page = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');

/** A function of the page, with stand-ins for the things of the page that it uses */
function fromPage(name: string, standIns: Record<string, unknown>): (...args: unknown[]) => unknown {
  const source = new RegExp(` {6}(?:async )?function ${name}\\([\\s\\S]*?\\n {6}\\}`).exec(page)?.[0] ?? '';
  return new Function(...Object.keys(standIns), `${source}\nreturn ${name};`)(...Object.values(standIns)) as (...args: unknown[]) => unknown;
}

describe('the buttons of the web app', () => {
  it('opens a raw file or a day again from its tab, and a page as before', () => {
    const opened: string[] = [];
    const open = (what: string) => (id: string) => { opened.push(`${what} ${id}`); };
    const tabs = [{ id: 'raw:2026-12-28/note.txt', type: 'raw' }, { id: 'date-folder:2026-12-28', type: 'raw' }, { id: 'raw: a page', type: 'wiki' }];
    const activateTab = fromPage('activateTab', { state: { tabs }, isViewTab: () => false, renderTabs: () => undefined,
      viewRawFile: open('file'), viewDateFolder: open('day'), openPage: open('page') });
    for (const { id } of tabs) activateTab(id);
    expect(opened).toEqual(['file 2026-12-28/note.txt', 'day 2026-12-28', 'page raw: a page']);
  });

  it('keeps every entry of the menu in the file tree alive', () => {
    interface Node { className: string; clicked?: () => void }
    const element = () => {
      let children: Node[] = [];
      return { style: {}, className: '', get children() { return children; }, get innerHTML() { return ''; },
        set innerHTML(_html: string) { children = children.map(({ className }) => ({ className })); }, // a browser makes new nodes, without the old listeners
        insertAdjacentHTML: () => undefined, appendChild: (child: Node) => { children.push(child); }, getBoundingClientRect: () => ({}),
        addEventListener(this: Node, _type: string, listener: () => void) { this.clicked = listener; } };
    };
    for (const [type, count] of [['raw', 5], ['wiki', 8], ['dir', 2]] as const) {
      const made: ReturnType<typeof element>[] = [];
      const document = { createElement: () => { made.push(element()); return made.at(-1); }, body: { appendChild: () => undefined } };
      fromPage('showTreeContextMenu', { document, window: {}, closeTreeContextMenu: () => undefined, isBookmarked: () => false })(
        { preventDefault: () => undefined, stopPropagation: () => undefined }, 'Note', 'notes/note.md', type);
      const entries = made[0]?.children.filter(({ className }) => className === 'ctx-menu-item') ?? [];
      expect([type, entries.length, entries.filter(({ clicked }) => clicked).length]).toEqual([type, count, count]);
    }
  });

  it('saves an answer as a page, whatever letters the question has', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wikimem-save-answer-'));
    mkdirSync(join(root, '.wikimem'));
    const off = { enabled: false };
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
      { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const listen = vi.spyOn(Server.prototype, 'listen');
    createServer(root, 0); // 0 picks a free port
    const server = listen.mock.contexts[0] as Server;
    try {
      await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const messages: string[] = [];
      const save = fromPage('queryActionSavePage', { fetch: (path: string, init: RequestInit) => fetch(base + path, init),
        _queryFlash: (message: string) => { messages.push(message); }, loadTree: () => undefined });
      await save("What's a \"harness\"?", 'It holds the model.');
      await save('什么是智能体？', '一个程序。');
      await save("What's a \"harness\"?", 'Another answer.');
      expect(messages).toEqual(['✓ Saved as "What\'s a "harness"?"', '✓ Saved as "什么是智能体？"', "Couldn't save page: Page already exists"]);
      expect(existsSync(join(root, 'wiki', 'what-s-a-harness.md'))).toBe(true);
      const { title, content } = (await (await fetch(`${base}/api/pages/${encodeURIComponent("What's a \"harness\"?")}`)).json()) as Record<string, string>;
      expect(title).toBe("What's a \"harness\"?");
      expect(content).toContain('It holds the model.');
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
