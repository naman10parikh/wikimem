/** Rules for pages and private files that must hold for any input. The seed is fixed, so a failure repeats. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inspect, isDeepStrictEqual } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { deleteAllVaultData } from '../src/core/privacy.js';
import { readPageVersions, readWikiPage, writeWikiPage, writeWikiPageVersioned } from '../src/core/vault.js';
import { createServer } from '../src/web/server.js';

let seed = 166;
function random(): number { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
const upTo = <T>(most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make);
const BOM = '\u{feff}';
const PIECES = ['---', '---', '\n', '\n', '\r\n', '\n---\n', ' ', '- ', '# ', ': ', "'", '"', '\\', '|', '\0', '\t', BOM, '```', '{}', '[[Rust]]',
  'title: Rust: an intro', 'title: x', 'Some text', 'é', 'Привет', '日本語', 'مرحبا', '👩‍👩‍👧', '0', '-1', '1e309', 'NaN', 'null', '2026-12-28', 'x'.repeat(90)];
/** Empty, short, repeated, long or cut off. Half an emoji becomes "?" here, since no file can hold it */
function text(): string {
  const whole = upTo(6, () => pick(PIECES).repeat(pick([1, 1, 1, 1, 2, 80]))).join('');
  return Buffer.from(pick([whole, whole, whole.slice(0, Math.floor(random() * whole.length))])).toString();
}
/** A detail, such as a title. The line ends after it may go */
const word = (): string => text().trimEnd();
const value = (): unknown => pick([word(), word(), 0, -1.5, 1e21, NaN, true, null, upTo(3, word), { [word()]: word() }]);

/** Tries the rule on 1,000 inputs, and shows the shortest input that breaks it */
function always<T>(make: (i: number) => T, holds: (input: T, i: number) => boolean): void {
  const broken = Array.from({ length: 1000 }, (_, i) => make(i)).filter((input, i) => {
    try { return !holds(input, i); } catch { return true; } // a crash breaks the rule too
  }).map((input) => inspect(input, { depth: 9, maxStringLength: 400 })).sort((a, b) => a.length - b.length);
  expect(broken[0], `${broken.length} of 1000 inputs break the rule`).toBeUndefined();
}

const vault = mkdtempSync(join(tmpdir(), 'wikimem-pages-'));
const page = join(vault, 'wiki', 'page.md');
mkdirSync(dirname(page));
afterAll(() => rmSync(vault, { recursive: true, force: true }));

describe('text in a page is never run as a program', () => {
  const marks = globalThis as { ran?: unknown };
  const LANGUAGES = ['js', 'JS', ' javascript', 'JavaScript\t', 'js\r', '', 'yaml', 'json', 'coffee'];
  const CODE = ['{ title: (globalThis.ran = 1) }', 'globalThis.ran = 1', '!!js/function "function () { globalThis.ran = 1 }"'];
  it('for any page, read or written', () => always((i) =>
    `${pick(['', '', BOM])}---${pick(LANGUAGES)}\n${pick(CODE)} // ${i}${pick(['\n---\n', '\n', ''])}${text()}`, (raw) => {
    writeFileSync(page, raw);
    for (const use of [() => readWikiPage(page), () => writeWikiPage(page, `${raw} `, { title: 'x' })]) {
      try { use(); } catch { /* broken front matter is an answer too */ }
    }
    return !('ran' in marks) || !delete marks.ran;
  }));
  it('for a page that starts with ---js: it is all text', () => {
    const raw = '---js\n{ title: (globalThis.ran = 1) }\n---\nText\n';
    writeFileSync(page, raw);
    expect(readWikiPage(page)).toMatchObject({ title: 'page', content: raw, frontmatter: {} });
  });
});

describe('a page reads back as it was written, and a new version keeps the old one', () => {
  it('for any text and details', () => always(() =>
    ({ content: text(), details: { title: word(), ...Object.fromEntries(upTo(3, () => [word(), value()])) } }), ({ content, details }) => {
    writeWikiPage(page, content, details);
    const read = readWikiPage(page);
    return [content, `${content}\n`].includes(read.content) && isDeepStrictEqual(read.frontmatter, details);
  }));
  it('for any page a person typed', () => always(() => pick(['', '---\n', '---js\n']) + text(), (raw, i) => {
    writeFileSync(join(vault, 'wiki', `${i}.md`), raw);
    writeWikiPageVersioned(join(vault, 'wiki', `${i}.md`), 'New text', { title: 'New' }, vault);
    const old = readPageVersions(vault, String(i))[0];
    if (!old || !raw.endsWith(old.content)) return false;
    const above = raw.slice(0, raw.length - old.content.length).replace(BOM, ''); // front matter, or nothing
    return Object.keys(old.frontmatter).length > 0 || !/[^\s-]/.test(above);
  }));
  it('for a heading between two rules, and a title with a colon', () => {
    writeWikiPage(page, '---\n# Week 1\n---\nText\n', { title: 'Notes' });
    expect(readWikiPage(page)).toMatchObject({ content: '---\n# Week 1\n---\nText\n', frontmatter: { title: 'Notes' } });
    writeFileSync(page, '---\ntitle: Rust: an intro\n---\nText\n');
    writeWikiPageVersioned(page, 'New text', { title: 'Rust' }, vault);
    expect(readPageVersions(vault, 'page')).toMatchObject([{ content: '---\ntitle: Rust: an intro\n---\nText\n' }]);
  });
  it('for a save from the web editor, which sends the text without the details', async () => {
    const web = join(vault, 'web'); // a vault of its own, with one page
    for (const folder of ['wiki', '.wikimem']) mkdirSync(join(web, folder), { recursive: true });
    const off = { enabled: false };
    writeFileSync(join(web, '.wikimem', 'scheduler-state.json'), JSON.stringify(
      { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
    const lakes = join(web, 'wiki', 'lakes.md');
    writeFileSync(lakes, '---\ntitle: Lakes\ntags: [water]\n---\nOld text\n');
    const listen = vi.spyOn(Server.prototype, 'listen');
    createServer(web, 0); // on 127.0.0.1, and 0 picks a free port
    const server = listen.mock.contexts[0] as Server;
    await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
    const put = (content: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pages/lakes`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Connection: 'close' }, body: JSON.stringify({ content }) });
    await put('New text');
    expect(readFileSync(lakes, 'utf-8')).toBe('---\ntitle: Lakes\ntags:\n  - water\n---\nNew text\n');
    await put('---\ntitle: Seas\n---\nWhole page');
    expect(readFileSync(lakes, 'utf-8')).toBe('---\ntitle: Seas\n---\nWhole page');
    await new Promise((done) => server.close(done));
  });
});

it('"delete all data" leaves no copy of a page, a source or a key, whatever its file is called', () => {
  const folders = ['raw', 'wiki', '.wikimem', '.wikimem/history/snapshots/a1', '.wikimem/versions', '.wikimem-repos/a1/repo']
    .flatMap((folder) => [folder, `${folder}/.hidden`, `${folder}/日本語`]);
  for (const folder of folders) mkdirSync(join(vault, folder), { recursive: true });
  const files = Array.from({ length: 1000 }, (_, i) => `${pick(folders)}/${i}${pick(['', '.md', '.json', '.jsonl', '.log', '.pdf', ' é'])}`);
  for (const file of [...files, 'notes.txt']) writeFileSync(join(vault, file), 'private');
  deleteAllVaultData(vault);
  const left = files.filter((file) => existsSync(join(vault, file))).sort((a, b) => a.length - b.length);
  expect(left[0], `${left.length} of 1000 files are left`).toBeUndefined();
  expect(existsSync(join(vault, 'notes.txt'))).toBe(true); // the person's own file
});
