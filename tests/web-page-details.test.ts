/** What the web app asks the server about one page: which one is meant, and a change of its details that keeps the rest */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readWikiPage } from '../src/core/vault.js';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-details-'));
const wiki = join(root, 'wiki');
let server: Server;
let base = '';

beforeAll(async () => {
  for (const folder of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, folder));
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => { rmSync(wiki, { recursive: true, force: true }); mkdirSync(wiki); });
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const file = (path: string, text?: string): string => {
  if (text !== undefined) { mkdirSync(dirname(join(wiki, path)), { recursive: true }); writeFileSync(join(wiki, path), text); }
  return readFileSync(join(wiki, path), 'utf-8');
};
async function ask(method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('a change of the details of a page', () => {
  const MOON = '---\ntitle: Moon\ntags:\n  - sky\n  - "it\'s: near"\nnote: plain\n---\n\n# Moon\n\nnote: a line of the text\n';

  it('keeps the other details and the text, whatever the value holds', async () => {
    file('moon.md', MOON);
    const values = { tags: ['sky', "it's: near", 'round'], note: 'She said "yes": twice # really', related: ['[[Sun]]', '[[Mars: the red one]]'], stars: 5 };
    expect((await ask('PATCH', '/api/pages/Moon/details', values)).status).toBe(200);
    const { frontmatter, content } = readWikiPage(join(wiki, 'moon.md'));
    expect(frontmatter).toEqual({ title: 'Moon', ...values });
    expect(content).toBe('\n# Moon\n\nnote: a line of the text\n');

    await ask('PATCH', '/api/pages/Moon/details', { tags: null });
    expect(readWikiPage(join(wiki, 'moon.md')).frontmatter).not.toHaveProperty('tags');
  });

  it('takes the heading along when it changes the title', async () => {
    file('moon.md', MOON);
    await ask('PATCH', '/api/pages/Moon/details', { title: 'Our "Moon"' });
    const { title, content } = readWikiPage(join(wiki, 'moon.md'));
    expect([title, content]).toEqual(['Our "Moon"', '\n# Our "Moon"\n\nnote: a line of the text\n']);
  });

  it('is refused when the details cannot be read, and changes nothing', async () => {
    const broken = file('rust.md', '---\ntitle: Rust: an intro\n---\nText\n');
    for (let i = 0; i < 2; i++) { // the second time from a cache
      const { status, body } = await ask('PATCH', '/api/pages/rust/details', { tags: ['new'] });
      expect([status, String(body['error'])]).toEqual([500, expect.stringContaining('Failed to save details')]);
      expect(file('rust.md')).toBe(broken);
    }
  });

  it('keeps details that cannot be read when the text is edited: the editor gets them as text', async () => {
    const broken = file('rust.md', '---\ntitle: Rust: an intro\n---\nText\n');
    const { body } = await ask('GET', '/api/pages/rust/raw');
    await ask('PUT', '/api/pages/rust', { content: `${String(body['text'])}More\n` });
    expect(file('rust.md')).toBe(`${broken}More\n`);
  });
});

describe('a page asked for by its name', () => {
  it('comes with all pages of that title, or else of that file name', async () => {
    file('concepts/acme.md', '---\ntitle: Acme\n---\nOne\n');
    file('entities/acme.md', '---\ntitle: ACME\n---\nTwo\n');
    file('sources/acme.md', '---\ntitle: A letter\n---\nThree\n');
    const namesakes = async (name: string, path = ''): Promise<unknown> => (await ask('GET', `/api/pages/${name}${path}`)).body['namesakes'];
    expect(await namesakes('Acme')).toEqual([join('concepts', 'acme.md'), join('entities', 'acme.md')]);
    expect(await namesakes('A%20letter')).toEqual([join('sources', 'acme.md')]);
    expect(await namesakes('Acme', '?path=entities%2Facme.md')).toEqual([join('entities', 'acme.md')]);
  });

  it('comes with its path in every list', async () => {
    file('concepts/acme.md', '---\ntitle: Acme\ntags: [firm]\nsources: [raw/a.txt]\n---\nAbout the firm\n');
    file('entities/acme.md', '---\ntitle: Acme Ltd\ntags: [firm]\nsources: [raw/a.txt]\n---\nAbout the firm\n');
    writeFileSync(join(root, 'raw', 'a.txt'), 'A letter');
    const paths = (rows: unknown): unknown[] => (rows as Array<{ path: string }>).map(({ path }) => path).sort();
    const both = [join(wiki, 'concepts', 'acme.md'), join(wiki, 'entities', 'acme.md')];
    expect(paths((await ask('GET', '/api/search?q=acme')).body['results'])).toEqual(both);
    expect(paths((await ask('GET', '/api/raw/meta?path=a.txt')).body['linkedWikiPages'])).toEqual(both);
    expect(paths((await ask('GET', '/api/pages/Acme/similar')).body['similar'])).toEqual([both[1]]);
  });
});

it('gives a copy the title that was asked for, not the one of the original', async () => {
  const content = file('moon.md', '---\ntitle: >-\n  A title so long that\n  it goes on below\ntype: concept\n---\nText\n');
  await ask('POST', '/api/pages', { title: 'Moon "two"', slug: 'moon-copy', content });
  expect(readWikiPage(join(wiki, 'moon-copy.md'))).toMatchObject({ title: 'Moon "two"', frontmatter: { type: 'concept' }, content: 'Text\n' });
});

it('makes a new page in the folder that was asked for, in any script, and none outside the wiki', async () => {
  for (const slug of ['concepts/moon', 'a folder/über-uns', '日誌', 'my_note-2']) {
    expect((await ask('POST', '/api/pages', { title: 'Moon', slug })).status, slug).toBe(200);
    expect(readWikiPage(join(wiki, `${slug}.md`)).title).toBe('Moon');
  }
  const beside = readdirSync(root);
  for (const slug of ['../out', 'a/../../out', '/tmp/out', 'a//b', 'a/', '.hidden', 'a/.git', 'a\\b', '..', '-rf']) {
    expect((await ask('POST', '/api/pages', { title: 'Moon', slug })).status, slug).toBe(400);
  }
  expect(readdirSync(root)).toEqual(beside);
});

it('renames a page whose title takes several lines, and its details stay readable', async () => {
  file('moon.md', '---\ntitle: >-\n  A title so long that\n  it goes on below\ntype: concept\n---\nText\n');
  expect((await ask('POST', '/api/pages/moon/rename', { newTitle: 'Moon' })).status).toBe(200);
  expect(readWikiPage(join(wiki, 'moon.md'))).toMatchObject({ title: 'Moon', frontmatter: { title: 'Moon', type: 'concept' }, content: 'Text\n' });
});

it('tells the page which vault answers, so that a model picked for another one does not count', async () => {
  const stop = new AbortController();
  const res = await fetch(`${base}/api/pipeline/events`, { signal: stop.signal });
  const { value } = await res.body!.getReader().read();
  stop.abort();
  expect(JSON.parse(new TextDecoder().decode(value).replace(/^data: /, ''))).toEqual({ type: 'connected', vault: root });
});
