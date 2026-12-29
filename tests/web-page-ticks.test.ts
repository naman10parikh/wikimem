/** A tick on the page means that the server did it. The page's own functions run here against a server that refuses every change. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const NOTE = { path: '/vault/wiki/note.md', title: 'Note', frontmatter: { tags: ['old'], sources: ['raw/a.md'], related: ['[[Moon]]'], note: 'x' },
  raw: '---\ntitle: Note\ntags: ["old"]\nsources: ["raw/a.md"]\nrelated: ["[[Moon]]"]\nnote: "x"\n---\nText\n' };

/** Presses a button. Reading works; the answer to a change is given. Returns what the person can read afterwards */
async function press(name: string, args: unknown[], answer: { status: number; body: unknown }): Promise<string[]> {
  const said: string[] = [];
  const say = (message: string): void => { said.push(message); };
  const elements = new Map<string, object>();
  const element = (id: string): object => {
    if (!elements.has(id)) elements.set(id, { id, value: id === 'url-input' ? 'https://example.com/a' : 'Typed by a person, long enough', style: {}, dataset: {}, classList: { add: () => undefined, remove: () => undefined }, querySelector: () => element('inside'), remove: () => undefined });
    return elements.get(id)!;
  };
  const fetch = async (path: string, init?: { method?: string }) => {
    const change = init?.method && init.method !== 'GET';
    const body = change ? answer.body : path === '/api/connectors' ? { connectors: [{ id: 'one' }, { id: 'two' }] } : NOTE;
    const status = change ? answer.status : 200;
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
  };
  const nothing = (): undefined => undefined;
  const others = Object.fromEntries(['openPage', 'loadTree', 'loadHome', 'loadGitHistory', 'loadConnectors', 'renderPromptOverrides', 'closePromptModal', 'renderOAuthIntegrations',
    'renderConnectorsGrid', 'refreshObserverReportPanel', 'renderObserverDetailPanel', 'updatePageBookmarkBtn', 'renderTree'].map((fn) => [fn, nothing]));
  await fromPage(name, { ...others, fetch, document: { getElementById: element, querySelector: () => null }, showToast: say, alert: say, confirm: () => true, showInputModal: async () => 'A title',
    setTimeout: nothing, localStorage: { setItem: nothing }, console: { error: nothing, warn: nothing }, state: { editPagePath: NOTE.path }, OAUTH_PROVIDER_META: {}, pipeCustomSteps: [], pipeDisabledSteps: [],
    _promptOverrideData: {}, _bookmarksCache: [],
    File: class { constructor(readonly parts: unknown[], readonly name: string) {} arrayBuffer = async () => new ArrayBuffer(3); } })(...args); // Node 18 has none of its own
  return [...said, ...[...elements.values()].map((e) => (e as { textContent?: string }).textContent ?? '')].filter(Boolean);
}

const file = { name: 'a.md', arrayBuffer: async () => new ArrayBuffer(3), text: async () => 'abc' };
const UPLOADS: Array<[string, unknown[]]> = [['uploadFiles', [[file]]], ['handleTreeDrop', [{ dataTransfer: { files: [file] } }]], ['handleFolderUpload', [{ files: [file] }]],
  ['ingestRawText', []], ['submitWriteNote', []]];
const BUTTONS: Array<[string, unknown[]]> = [
  ['addPageTag', ['Note', 'new']], ['removePageTag', ['Note', 'old']], ['addPageSource', ['Note', 'raw/b.md']], ['removePageSource', ['Note', 'raw/a.md']],
  ['addPageRelated', ['Note', 'Sun']], ['removePageRelated', ['Note', '[[Moon]]']], ['updatePageProperty', ['Note', 'note', 'y']], ['changePageType', ['Note', 'entity']],
  ['submitAddProperty', [{ querySelector: () => ({ value: 'mood' }) }, 'Note']], ['commitTitleEdit', [{ textContent: 'New title' }, 'Note']], ['duplicateFile', ['Note', 'note.md', 'wiki']],
  ['saveGeneralSettings', []], ['saveAutoSetting', ['observer', 'enabled', true]], ['savePipelineConfig', []], ['savePromptOverride', ['llm-compile-user']], ['resetPrompt', ['llm-compile-user']],
  ['runAutomation', ['sourcing']], ['runObserverWithImprove', []], ['migrateHistoryToGit', []], ['syncConnector', ['one']], ['removeConnector', ['one']], ['disconnectOAuth', ['slack']],
  ['_disconnectAndRefresh', ['slack']], ['ingestUrl', []], ['submitOnboardUrl', []], ['_triggerConnectorSync', ['slack']], ['createNoteInFolder', ['concepts']], ...UPLOADS,
];
const looksDone = (said: string[]): string[] => said.filter((message) => /[✓✅↺]|^Note added|disconnected|^Disconnected|^Imported [1-9]|imported successfully|just now|complete/i.test(message));

describe('a change that the server refused', () => {
  it.each(BUTTONS)('%s says why, and shows no tick', async (name, args) => {
    const said = await press(name, args, { status: 500, body: { error: 'the disk is full' } });
    expect(looksDone(said)).toEqual([]);
    expect(said.join('\n')).toContain('the disk is full');
  });

  it('counts a connector only when all its files came in', async () => {
    const said = await press('syncAllConnectors', [], { status: 200, body: { filesIngested: 1, errors: ['b.pdf: no text'] } });
    expect(looksDone(said)).toEqual([]);
    expect(said.join('\n')).toContain('0/2');
  });

  it.each(UPLOADS)('%s shows no tick for a file that became no page', async (name, args) => {
    for (const [body, why] of [[{ status: 'uploaded', ingestError: 'no key' }, 'no key'], [{ status: 'ingested', pagesUpdated: 0, rejected: true, rejectionReason: 'a duplicate' }, 'a duplicate']] as const) {
      const said = await press(name, args, { status: 200, body });
      expect(looksDone(said)).toEqual([]);
      expect(said.join('\n')).toContain(why);
    }
  });

  it('says what the server names in an answer that looks fine', async () => {
    const cases = [['submitOnboardUrl', [], { rejected: true, rejectionReason: 'a duplicate' }], ['_triggerConnectorSync', ['slack'], { errors: ['no access'] }]] as const;
    for (const [name, args, body] of cases) {
      const said = await press(name, [...args], { status: 200, body });
      expect(looksDone(said)).toEqual([]);
      expect(said.join('\n')).toMatch(/a duplicate|no access/);
    }
  });

  it('is asked of a route that the server has', () => {
    const server = readFileSync(join(process.cwd(), 'src', 'web', 'server.ts'), 'utf-8');
    const routes = [...server.matchAll(/\bapp\.(?:get|post|put|patch|delete)\(\s*'([^']+)'/g)].map(([, r]) => new RegExp(`^${r!.replace(/:\w+/g, '[^/]+')}$`));
    // The address up to its first ?, with one word for each value put into it
    const asked = [...page.matchAll(/\b(?:api|send|fetch)\(\s*(["`])(\/api\/[^"`]*)\1(\s*\+)?/g)].map(([, , path, more]) => `${path!.replace(/\$\{[^}]*\}/g, 'x')}${more ? 'x' : ''}`.split('?')[0]!);
    expect(asked.length).toBeGreaterThan(80);
    expect(asked.filter((path) => !routes.some((route) => route.test(path)) && !routes.some((route) => route.test(`${path}/preview`)))).toEqual([]);
  });

  it('is never overlooked: no answer to a change is thrown away', () => {
    expect(page.match(/^ *await fetch\(/gm) ?? []).toEqual([]);
  });
});

describe('a change that the server made', () => {
  it.each([['addPageTag', ['Note', 'new']], ['saveGeneralSettings', []], ['uploadFiles', [[file]]], ['submitWriteNote', []], ['disconnectOAuth', ['slack']]] as Array<[string, unknown[]]>)(
    '%s says so', async (name, args) => {
      expect(looksDone(await press(name, args, { status: 200, body: { status: 'ingested', pagesUpdated: 2 } }))).not.toEqual([]);
    });
});
