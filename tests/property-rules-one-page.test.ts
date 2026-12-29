/** A change asked for one page changes that page and no other. The seed is fixed, so a failure repeats. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { inspect } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Git would only make it slow: this vault is no repository
vi.mock('../src/core/git.js', () => ({ isGitRepo: async () => false, autoCommit: async () => null }));

import { parsePage, slugify } from '../src/core/vault.js';
import { createServer } from '../src/web/server.js';

let seed = 166;
function random(): number { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
const maybe = <T>(value: T): T | undefined => pick([value, undefined]);

/** Tries the rule on 1,000 inputs, one after the other, and shows the shortest input that breaks it */
async function always<T>(make: (i: number) => T, holds: (input: T) => Promise<unknown>): Promise<void> {
  const broken: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const input = make(i);
    const why = await holds(input).catch((error: Error) => error.message); // a crash breaks the rule too
    if (why !== true) broken.push(inspect({ input, why }, { depth: 9, maxStringLength: 400 }));
  }
  broken.sort((a, b) => a.length - b.length);
  expect(broken[0], `${broken.length} of 1000 inputs break the rule`).toBeUndefined();
}

const root = mkdtempSync(join(tmpdir(), 'wikimem-one-page-'));
const wiki = join(root, 'wiki');
let server: Server;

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
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

interface Page { path: string; title?: string; details: string; text: string }
/** Few names, so that pages often share a file name or a title, or one page has the file name of another one's title */
function page(n: number): Page {
  const title = pick(['Apple', 'Plan', 'Old plan', 'apple', 'Rust: an intro', undefined, 'A plan so long that it goes on below']); // the fifth breaks the YAML
  const lines = [title === undefined ? '' : `title: ${title.replace(/^(A plan so long that) (.*)$/, '>-\n  $1\n  $2')}`, pick(['', 'type: concept', 'category: concept', 'tags: [fruit]'])].filter(Boolean);
  const text = [`Text of page ${n}`, ...['title: a line of the text', 'type: a line of the text'].filter(() => random() < 0.3)].join('\n');
  return { path: `${pick(['', 'concepts/', 'entities/', 'sources/web/'])}${pick(['apple', 'plan', 'old-plan', 'apple-copy-'])}.md`,
    title: title?.includes(':') ? undefined : title, details: lines.length > 0 ? `---\n${lines.join('\n')}\n---\n` : '', text: `${text}\n` };
}

/** The name that the file tree shows */
const nameOf = ({ path, title }: Page): string => title ?? basename(path, '.md');
const files = (): Record<string, string> => Object.fromEntries((readdirSync(wiki, { recursive: true }) as string[]).sort()
  .filter((path) => statSync(join(wiki, path)).isFile()).map((path) => [path, readFileSync(join(wiki, path), 'utf-8')]));

const CHANGES = {
  delete: ['DELETE', '', undefined], save: ['PUT', '', { content: 'Typed in the editor' }],
  validate: ['PATCH', '/validate', { validation_status: 'verified' }], rename: ['POST', '/rename', { newTitle: 'New name' }],
  move: ['POST', '/move', { targetCategory: 'moved' }], details: ['PATCH', '/details', { tags: ['fruit', 'red'], note: 'He said "yes": twice' }],
} as const;

async function ask(name: string, path: string | undefined, kind: keyof typeof CHANGES): Promise<number> {
  const [method, action, body] = CHANGES[kind];
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/api/pages/${encodeURIComponent(name)}${action}${path ? `?path=${encodeURIComponent(path)}` : ''}`,
    { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  await res.text();
  return res.status;
}

describe('a change asked for one page', () => {
  it('changes that page and no other, whatever names and titles the pages share', { timeout: 60_000 }, () => always((i) => {
    const pages = new Map(Array.from({ length: 2 + Math.floor(random() * 4) }, (_, n) => page(i * 10 + n)).map((p) => [p.path, p]));
    return { pages: [...pages.values()], kind: pick(Object.keys(CHANGES) as Array<keyof typeof CHANGES>), way: pick(['tree', 'open page', 'name alone']) };
  }, async ({ pages, kind, way }) => {
    rmSync(wiki, { recursive: true, force: true });
    for (const { path, details, text } of pages) {
      mkdirSync(dirname(join(wiki, path)), { recursive: true });
      writeFileSync(join(wiki, path), details + text);
    }
    const before = files();
    const target = pages[0]!;
    const name = nameOf(target);
    // The tree knows the path under wiki/, an open page its full path. A script may give only a name
    const status = await ask(name, { tree: target.path, 'open page': join(wiki, target.path), 'name alone': undefined }[way], kind);
    const after = files();

    const namesakes = pages.filter((p) => [name, slugify(name)].includes(basename(p.path, '.md')) || nameOf(p).toLowerCase() === name.toLowerCase());
    if (way === 'name alone' && namesakes.length > 1) return status === 409 && inspect(after) === inspect(before);
    if (status !== 200) return target.details.includes('Rust:') && ['validate', 'details'].includes(kind) && inspect(after) === inspect(before);

    const place = { rename: join(dirname(target.path), 'new-name.md'), move: join('moved', basename(target.path)) }[kind as string] ?? target.path;
    const { [target.path]: _, ...othersBefore } = before;
    const { [place]: changed, ...others } = after;
    if (inspect(others) !== inspect(othersBefore)) return 'another page changed';
    if (kind === 'delete') return changed === undefined || 'the page is still there';
    if (kind === 'details' && parsePage(changed ?? '', {}).data['note'] !== CHANGES.details[2].note) return 'the change is not in the details';
    if (kind === 'rename' && target.title && parsePage(changed ?? '', {}).data['title'] !== 'New name') return 'the new name is not in the details';
    return changed?.endsWith(kind === 'save' ? 'Typed in the editor\n' : target.text) || 'the text changed';
  }));

  it('deletes the copy, not the original, after "Duplicate" in the file tree', async () => {
    rmSync(wiki, { recursive: true, force: true });
    mkdirSync(join(wiki, 'concepts'), { recursive: true });
    const text = '---\ntitle: Zebra\n---\nYears of notes\n';
    for (const path of ['concepts/zebra.md', 'zebra-copy-.md']) writeFileSync(join(wiki, path), text);
    expect(await ask('Zebra', 'zebra-copy-.md', 'delete')).toBe(200);
    expect(files()).toEqual({ [join('concepts', 'zebra.md')]: text });
  });
});
