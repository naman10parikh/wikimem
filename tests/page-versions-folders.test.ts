/** Two folders can each have an apple.md. Each page keeps its own earlier versions, also when it moves or gets a new name. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { writeWikiPageVersioned } from '../src/core/vault.js';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-versions-'));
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

const save = (page: string, title: string, text: string): void =>
  writeWikiPageVersioned(join(root, 'wiki', `${page}.md`), text, { title }, root);

async function ask(path: string, body?: unknown): Promise<Response> {
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pages/${path}`, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Connection: 'close' },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}

/** The texts of a page before its latest one, the oldest first */
async function earlier(title: string): Promise<string[]> {
  const { versions } = (await (await ask(`${encodeURIComponent(title)}/versions`)).json()) as { versions: Array<{ content: string }> };
  return versions.map(({ content }) => content.trim());
}

describe('the earlier versions of a page', () => {
  it('are its own, though another folder has a page with the same file name', async () => {
    save('fruits/apple', 'The apple tree', 'It is green.');
    save('companies/apple', 'Apple Inc.', 'It makes phones.');
    save('fruits/apple', 'The apple tree', 'It is green or red.');
    save('companies/apple', 'Apple Inc.', 'It makes phones and laptops.');
    expect(await earlier('The apple tree')).toEqual(['It is green.']);
    expect(await earlier('Apple Inc.')).toEqual(['It makes phones.']);
  });

  it('go along when the page moves or gets a new name, and a new page starts without them', async () => {
    save('fruits/plum', 'Plum', 'It is blue.');
    save('fruits/plum', 'Plum', 'It is blue and sweet.');
    expect((await ask('Plum/move', { targetCategory: 'trees' })).status).toBe(200);
    expect(await earlier('Plum')).toEqual(['It is blue.']);
    expect((await ask('Plum/rename', { newTitle: 'Damson' })).status).toBe(200);
    expect(await earlier('Damson')).toEqual(['It is blue.']);
    save('trees/plum', 'Plum', 'Another plum.');
    expect(await earlier('Plum')).toEqual([]);
  });

  it('stay in reach when an older wikimem kept them under the file name alone', async () => {
    const old = [{ version: 1, timestamp: '2026-01-01', content: 'It is yellow.', frontmatter: { title: 'Pear' } }];
    mkdirSync(join(root, 'wiki', 'fruits'), { recursive: true });
    writeFileSync(join(root, 'wiki', 'fruits', 'pear.md'), '---\ntitle: Pear\n---\nIt is yellow or green.\n');
    mkdirSync(join(root, '.wikimem', 'versions'), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'versions', 'pear.versions.json'), JSON.stringify(old));
    expect(await earlier('Pear')).toEqual(['It is yellow.']);
    save('companies/pear', 'Pear Ltd.', 'It sells pears.');
    save('fruits/pear', 'Pear', 'It is juicy.');
    expect(await earlier('Pear')).toEqual(['It is yellow.', 'It is yellow or green.']);
    expect(await earlier('Pear Ltd.')).toEqual([]);
  });
});
