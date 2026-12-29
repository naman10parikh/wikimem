/** What a person types on the page goes into the page that they see, and only what they typed. The page's own functions run here with small stand-ins. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';

const page = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');

/** A function of the page with the page's functions that it calls, and stand-ins for everything else */
function fromPage(name: string, standIns: Record<string, unknown>): (...args: unknown[]) => unknown {
  const sources = new Map<string, string>();
  const add = (fn: string): void => {
    if (fn in standIns || sources.has(fn)) return;
    // On one line, or up to a closing brace as far in as its first word
    const found = ['.*\\}$', '[\\s\\S]*?\\n {6}\\}'].map((rest) => new RegExp(`^ {6}(?:async )?function ${fn}\\(${rest}`, 'm').exec(page)?.[0]);
    sources.set(fn, found.find(Boolean) ?? '');
    for (const [, called] of (sources.get(fn) ?? '').matchAll(/(?<![.\w])(\w+)\(/g)) add(called!);
  };
  add(name);
  return new Function(...Object.keys(standIns), `${[...sources.values()].join('\n')}\nreturn ${name};`)(...Object.values(standIns)) as (...args: unknown[]) => unknown;
}

const nothing = (): undefined => undefined;
interface Shown { textContent: string; innerHTML: string; value: string; onblur: unknown; editable: boolean; focused: boolean }

/** The page view with page "Moon" open in it: its title can be typed over, and its path is where a save goes */
function pageView(answer: (path: string) => unknown) {
  const elements = new Map<string, Shown>();
  const element = (id: string): Shown => {
    if (!elements.has(id)) {
      const one: Shown & Record<string, unknown> = { textContent: '', innerHTML: '', value: '', onblur: null, editable: false, focused: false, style: {}, dataset: {}, classList: { add: nothing, remove: nothing },
        setAttribute: () => { one.editable = true; }, removeAttribute: () => { one.editable = false; }, blur: () => { one.focused = false; (one.onblur as (() => void) | null)?.(); } };
      elements.set(id, one);
    }
    return elements.get(id)!;
  };
  Object.assign(element('page-title'), { textContent: 'Moon', onblur: () => 'renames Moon', editable: true });
  const state = { editing: false, editTabType: 'wiki', editPagePath: '/vault/wiki/moon.md', editPageTitle: 'Moon', activeTabId: 'Moon', tabs: [], allPages: [], viewMode: 'page' } as Record<string, unknown>;
  const asked: string[] = [];
  const standIns = { state, openedPath: new Map([['Acme', '/vault/wiki/old/acme.md']]), document: { getElementById: element }, showToast: nothing, console: { error: nothing, warn: nothing },
    fetch: async (path: string) => { asked.push(path); const body = answer(path); return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body }; },
    ...Object.fromEntries(['showView', 'openTab', 'renderTabs', 'pushRecentPage', 'closeSearchOverlay', 'addCopyButtons', 'loadTree', 'loadHome'].map((fn) => [fn, nothing])),
    exitEditMode: () => { state['editing'] = false; } };
  /** A click into the text opens the editor, as long as a page is open */
  const clicked = (): void => { state['editing'] = state['editTabType'] === 'wiki'; };
  return { standIns, state, element, asked, clicked };
}
/** Nothing here can change page "Moon" any more */
const isForgotten = ({ state, element }: ReturnType<typeof pageView>): unknown[] =>
  [state['editPagePath'], state['editTabType'] === 'wiki', state['editing'], element('page-title').editable, element('page-title').onblur];
const FORGOTTEN = [null, false, false, false, null];

describe('the script of the page', () => {
  it('can be read by a browser, and no button calls a function that is gone', () => {
    expect(() => new Script(/<script>([\s\S]*)<\/script>/.exec(page)![1]!)).not.toThrow();
    const buttons = [...page.matchAll(/\son[a-z]+="([^"]*)"/g)].map(([, code]) => code).join('\n');
    const called = new Set([...buttons.matchAll(/(?<![.\w$])(\w+)\(/g)].map(([, fn]) => fn!));
    const known = ['if', 'function', 'setTimeout', 'parseInt', 'var']; // the browser's own, and var() of a style
    expect([...called].filter((fn) => !known.includes(fn) && !page.includes(`function ${fn}(`))).toEqual([]);
  });
});

describe('opening a page', () => {
  it('has one way: a wrapper around openPage once dropped the path, and the original opened instead of its copy', () => {
    expect(page.match(/function openPage\(/g)).toHaveLength(1);
    expect(page).not.toMatch(/\bopenPage = /);
  });

  it('shows in a duplicated tab what the first tab shows', () => {
    const [opened, views]: string[][] = [[], []];
    const state = { activeTabId: '', tabs: [{ id: 'Moon-dup-1', of: 'Moon', title: 'Moon', type: 'wiki' }, { id: 'Sun', title: 'Sun', type: 'wiki' },
      { id: '__view:graph-dup-2', of: '__view:graph', title: 'Graph', type: 'graph' }, { id: 'raw:a.md-dup-3', of: 'raw:a.md', title: 'a.md', type: 'raw' }] };
    const standIns = { state, renderTabs: nothing, VIEW_TABS: { graph: { viewMode: 'graph' } }, showView: (v: string) => views.push(v), openPage: (t: string) => opened.push(t), viewRawFile: (f: string) => opened.push(f), viewDateFolder: nothing,
      loadPipelineView: nothing, loadTimelapse: nothing, initConnectorsView: nothing, loadObserverView: nothing };
    for (const { id } of state.tabs) { fromPage('activateTab', standIns)(id); expect(state.activeTabId).toBe(id); }
    expect([opened, views]).toEqual([['Moon', 'Sun', 'a.md'], ['graph']]);
  });

  it('carries the path from each row that stands for one page', () => {
    // A row made from a page object (p, r, b): its title alone could also mean a namesake
    const rows = [...page.matchAll(/<(?:a|div|span)[^<]*?openPage\([^<]*?data-title="\$\{esc\((p|r|b)\.title\)\}"[^<]*?>/g)].map(([row]) => row);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.filter((row) => !/openPage\(this\.dataset\.title,false,this\.dataset\.path\)/.test(row) || !/data-path="\$\{esc\((p|r|b)\.path\)\}"/.test(row))).toEqual([]);
  });

  it('asks which one when a name fits several pages, and leaves nothing of the page before to type into', async () => {
    const view = pageView(() => ({ title: 'Acme', path: '/vault/wiki/acme.md', namesakes: ['acme.md', 'entities/acme.md'] }));
    await fromPage('openPage', view.standIns)('Acme');
    const { innerHTML } = view.element('page-body');
    expect([...innerHTML.matchAll(/data-path="([^"]*)"/g)].map(([, path]) => path)).toEqual(['acme.md', 'entities/acme.md']);
    expect(isForgotten(view)).toEqual(FORGOTTEN);
  });

  it('asks too when the page of a tab was moved or deleted since, and its name leads to another', async () => {
    const view = pageView((path) => (path.includes('?path=') ? undefined : { title: 'Acme', path: '/vault/wiki/acme.md', namesakes: ['acme.md'] }));
    await fromPage('openPage', view.standIns)('Acme', true);
    expect(view.asked).toEqual([`/api/pages/Acme?path=${encodeURIComponent('/vault/wiki/old/acme.md')}`, '/api/pages/Acme']);
    expect(view.element('page-body').innerHTML).toContain('moved, renamed or deleted');
    expect(isForgotten(view)).toEqual(FORGOTTEN);
  });

  it.each([['a page that does not exist', 'openPage', 'No such page', undefined], ['a page that cannot be shown', 'openPage', 'Broken', { namesakes: ['broken.md'], path: '/vault/wiki/broken.md' }],
    ['a raw file', 'viewRawFile', 'note.txt', { size: 3, previewType: 'other', extension: '.zip' }], ['a day', 'viewDateFolder', '2026-12-01', { files: [], uncataloged: [] }]])(
    'leaves nothing of the page before to type into: %s', async (_what, open, name, answer) => {
      const view = pageView(() => { view.clicked(); return answer; });
      await fromPage(open, view.standIns)(name);
      expect(isForgotten(view)).toEqual(FORGOTTEN);
      expect(view.element('page-title').textContent).not.toBe('Moon');
    });

  it('ends the editing of the page before, its text and its title, also when it began while the next page was on its way', async () => {
    const view = pageView(() => { view.clicked(); return { title: 'Sun', path: '/vault/wiki/sun.md', namesakes: ['sun.md'] }; });
    const title = view.element('page-title');
    const drawn: unknown[] = [];
    Object.assign(title, { focused: true, onblur: () => { drawn.push('Moon is renamed'); } });
    await fromPage('openPage', { ...view.standIns, updatePageBookmarkBtn: nothing, renderConfidenceBadge: () => { drawn.push(view.state['editPagePath'], view.state['editing'], title.focused); } })('Sun');
    expect(drawn).toEqual(['/vault/wiki/sun.md', false, false]);
  });

  it('saves a detail in the page it was typed for, when its field goes because another page came', async () => {
    const view = pageView(() => ({ path: '/vault/wiki/moon.md', frontmatter: { note: 'old' } }));
    const leave: Array<() => unknown> = [];
    const input = { value: '', addEventListener: (type: string, listener: () => unknown) => { if (type === 'blur') leave.push(listener); }, focus: nothing, select: nothing };
    const field = { textContent: 'old', querySelector: nothing, appendChild: nothing };
    fromPage('startEditProperty', { ...view.standIns, document: { createElement: () => input } })(field, 'Moon', 'note');
    view.state['editPagePath'] = '/vault/wiki/sun.md';
    input.value = 'typed';
    await leave[0]!();
    expect(view.asked).toEqual(['', '/details'].map((action) => `/api/pages/Moon${action}?path=${encodeURIComponent('/vault/wiki/moon.md')}`));
  });
});

// ── The editor, on a small stand-in for the elements of a page ──

let seed = 166;
function random(): number { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;

class Part {
  childNodes: Part[] = [];
  innerHTML = '';
  append(...parts: Part[]): void { this.childNodes.push(...parts); }
  replaceChildren(...parts: Part[]): void { this.childNodes = parts; }
  cloneNode(): Part { return Object.assign(new Part(), { innerHTML: this.innerHTML }); } // a browser copies no property that a script set
}
const editor = {
  document: { createElement: () => new Part() },
  // The parts of a text end with its blank lines, as in marked. HTML and back loses the form, as in Turndown
  marked: { lexer: (text: string) => (text.match(/\n+(?=[^\n]|$)|[^\n]+(?:\n[^\n]+)*(?:\n\n+)?/g) ?? []).map((raw) => ({ raw })), parser: ([token]: [{ raw: string }]) => `<p>${token.raw.trim()}</p>` },
  _td: { turndown: (part: Part) => part.childNodes.map((one) => `made from HTML: ${one.innerHTML}`).join('\n\n') },
  cleanHtml: (html: string) => html, renderWikilinks: (html: string) => html,
};
const BLOCKS = ['# Moon', 'The first lines.', '| a | b |\n| --- | --: |\n| 1 | 2 |', '- [x] done\n- [ ] open', '<!-- a remark -->', 'A note[^1] with snake_case.', '~~struck~~'];

describe('the editor', () => {
  it('gives back every part that nobody touched as it stands in the file', () => {
    const showText = fromPage('showText', editor);
    const editedText = fromPage('editedText', editor);
    for (let i = 0; i < 1000; i++) {
      const blocks = Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick(BLOCKS));
      const text = `\n${blocks.map((block) => block + pick(['\n\n', '\n\n\n'])).join('').trimEnd()}\n`;
      const body = new Part();
      showText(body, text);
      expect(editedText(body)).toBe(text);

      const touched = pick(body.childNodes.filter(({ innerHTML }) => innerHTML !== '<p></p>'));
      const before = (touched as unknown as { _markdown: string })._markdown.trim();
      touched.innerHTML = '<p>Typed</p>';
      const saved = editedText(body) as string;
      expect(saved.split('made from HTML').length).toBe(2);
      const place = body.childNodes.filter(({ innerHTML }) => innerHTML !== '<p></p>').indexOf(touched);
      expect(before).toBe(blocks[place]);
      expect(saved.trim().split(/\n\n+/)).toEqual(blocks.map((block, n) => (n === place ? 'made from HTML: <p>Typed</p>' : block)));
    }
  });

  it('opens on the text of the file, which the view shows only in part, and not when another page was opened meanwhile', async () => {
    const source = { text: '\n# Moon\n\nThe first lines.\n', slug: 'moon', path: '/vault/wiki/moon.md' };
    for (const opened of ['/vault/wiki/moon.md', '/vault/wiki/other.md']) {
      const view = pageView(() => { view.state['editPagePath'] = opened; return source; });
      const body = Object.assign(new Part(), { classList: { add: nothing }, focus: nothing, addEventListener: nothing });
      const document = { ...editor.document, getElementById: (id: string) => (id === 'page-body' ? body : view.element(id)) };
      await fromPage('activateWysiwyg', { ...view.standIns, ...editor, document })();
      const isMoon = opened === source.path;
      expect([view.state['editing'], body.childNodes.map(({ innerHTML }) => innerHTML).join('')]).toEqual(isMoon ? [true, '<p></p><p># Moon</p><p>The first lines.</p><p></p>'] : [false, '']);
    }
  });

  it('starts on a new page with the text of its file: from the template, its details would end up in the text', () => {
    expect(page).not.toMatch(/enterEditMode\((?:tpl|template)\)/);
  });
});

describe('a model picked in the Ask box', () => {
  it('counts for the vault it was picked in, not for the next one on this port', () => {
    const view = pageView(nothing);
    let reloads = 0;
    const source = {} as { onmessage: (event: { data: string }) => void };
    fromPage('connectPipelineSSE', { ...view.standIns, pipelineEventSource: null, EventSource: function () { return source; }, location: { reload: () => { reloads++; } } })();
    const connect = (vault: string): void => source.onmessage({ data: JSON.stringify({ type: 'connected', vault }) });
    const pickAfter = (vault: string): string => { view.element('query-model').value = 'claude-sonnet-5-6'; connect(vault); return view.element('query-model').value; };
    expect([pickAfter('/cloud'), reloads]).toEqual(['', 0]); // a pick that the browser put back
    expect([pickAfter('/cloud'), reloads]).toEqual(['claude-sonnet-5-6', 0]); // the same vault, after a break
    expect([pickAfter('/private'), reloads]).toEqual(['', 1]);
    view.state['wysiwygDirty'] = true; // unsaved words stay on the screen
    expect([pickAfter('/cloud'), reloads]).toEqual(['', 1]);
  });

  it('is not saved in the browser', () => {
    expect(page).not.toMatch(/localStorage\.setItem\("wikimem_query_model"/);
  });
});
