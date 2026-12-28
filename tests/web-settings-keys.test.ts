/** The key boxes in Settings: a key typed there is saved, tested and used. The page's own functions run here with small stand-ins. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const usedKeys = vi.hoisted((): unknown[] => []);
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  static NotFoundError = class extends Error {};
  messages = { create: async () => { throw new Error('no answer in this test'); } };
  constructor({ apiKey }: { apiKey?: string }) { usedKeys.push(apiKey); }
} }));

import { createServer } from '../src/web/server.js';

const page = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');
const AREAS = ['ingest', 'query', 'observer'];

/** The Models section as the page draws it: its boxes by id, the ids of the three key boxes, and the Test buttons by task */
function drawn(config: Record<string, unknown>) {
  const source = /const mkModelBlock = [\s\S]*?\n {10}\};/.exec(page)?.[0] ?? '';
  const html = new Function('cd', 'esc', 'areas', `${source}
    return areas.map((a) => mkModelBlock(a, a, '', a + '_company', a + '_model', a + '_api_key')).join('');`)(config, (text: string) => text, AREAS) as string;
  const boxes = new Map([...html.matchAll(/<(?:input|(select))[^>]*? id="([^"]+)"[^>]*>/g)].map(({ 0: tag, 1: isSelect, 2: id = '', index }) => {
    const options = isSelect ? html.slice(index, html.indexOf('</select>', index)) : tag.replace(/.* id=/, ' id=');
    const value = (/value="([^"]*)" selected/.exec(options) ?? /value="([^"]*)"/.exec(options))?.[1] ?? '';
    const [placeholder, company] = ['placeholder', 'data-company'].map((name) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]);
    return [id, { value, placeholder, dataset: { company }, closest: () => ({ style: {} }) }] as const;
  }));
  const testButtons = Object.fromEntries([...html.matchAll(/testProviderKey\('(\w+)'[^>]*data-company="([^"]*)"/g)].map(([, area, company]) => [area, { dataset: { company } }]));
  return { boxes, testButtons, keyBoxes: [...html.matchAll(/ id="([^"]+)" type="password"/g)].map(([, id]) => id ?? '') };
}

/** A function of the page, run on these boxes. It gives back what the page sent, and what it then showed */
async function run(name: string, args: unknown[], { boxes, testButtons }: ReturnType<typeof drawn>, answer: Partial<Response>) {
  const source = new RegExp(` {6}(?:async )?function ${name}\\([\\s\\S]*?\\n {6}\\}`).exec(page)?.[0] ?? '';
  const status = { textContent: '', className: '', innerHTML: '' };
  const sent: Array<Record<string, string>> = [];
  const stubs = {
    document: {
      getElementById: (id: string) => (id === 'provider-status' ? status : boxes.get(id)
        ?? (id.endsWith('-key-row') ? { style: {}, querySelector: () => testButtons[id.replace('-key-row', '')] } : null)),
      querySelector: (path: string) => boxes.get(path.split('#').at(-1) ?? '') ?? null,
    },
    fetch: async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ status: 'ok' }), ...answer }; },
    setTimeout: () => undefined,
  };
  await (new Function(...Object.keys(stubs), `${source}\nreturn ${name};`)(...Object.values(stubs)) as (...a: unknown[]) => Promise<void>)(...args);
  return { sent: sent[0], shown: status.textContent };
}

describe('the key boxes in Settings', () => {
  it('save a typed key, and an empty box leaves the saved key alone', async () => {
    const section = drawn({ provider: 'claude' });
    expect(section.keyBoxes).toHaveLength(3);
    section.boxes.get(section.keyBoxes[1]!)!.value = ' typed-for-ask ';
    const { sent, shown } = await run('saveProviderSettings', [], section, {});
    expect(sent).toMatchObject({ query_api_key: 'typed-for-ask' });
    expect(Object.keys(sent!).filter((key) => key.endsWith('_api_key'))).toEqual(['query_api_key']);
    expect(shown).toBe('✓ Saved');
  });

  it('do not say "Saved" when the server could not save', async () => {
    const { shown } = await run('saveProviderSettings', [], drawn({}), { ok: false });
    expect(shown).toBe('✗ Failed');
  });

  it('test the key that was typed', async () => {
    const section = drawn({});
    section.boxes.get(section.keyBoxes[0]!)!.value = 'typed-for-ingest';
    const { sent, shown } = await run('testProviderKey', ['ingest', 'anthropic'], section, {});
    expect(sent).toMatchObject({ apiKey: 'typed-for-ingest' });
    expect(shown).toBe('✓ Connected');
  });

  it('show the company of the saved model, and that a key is saved for it', () => {
    const { boxes, testButtons } = drawn({ query_model: 'gpt-4o', query_api_key: 'sk-o…' });
    expect(boxes.get('query-apikey')).toMatchObject({ placeholder: 'Saved: sk-o…', dataset: { company: 'openai' } });
    expect(testButtons['query']?.dataset.company).toBe('openai');
  });

  it('do not pass the saved key on to another company', async () => {
    const section = drawn({ query_model: 'claude-sonnet-5-6', query_api_key: 'sk-a…' });
    const savedAfter = async (company: string) => {
      await run('onModelCompanyChange', ['query_company', 'query_model', 'query_api_key', company], section, {});
      return (await run('saveProviderSettings', [], section, {})).sent;
    };
    expect(await savedAfter('openai')).toHaveProperty('query_api_key', null);
    expect(section.testButtons['query']?.dataset.company).toBe('openai');
    expect(await savedAfter('anthropic')).not.toHaveProperty('query_api_key'); // back to the company it is for
  });
});

describe('a key saved for one task', () => {
  const root = mkdtempSync(join(tmpdir(), 'wikimem-task-keys-'));
  let server: Server;

  beforeAll(async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    for (const folder of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, folder));
    writeFileSync(join(root, 'config.yaml'), 'provider: claude\ningest_api_key: for-ingest\nobserver_api_key: for-observer\n');
    for (const page of ['a', 'b']) writeFileSync(join(root, 'wiki', `${page}.md`), `---\ntitle: ${page}\nsummary: About ${page}\ntags: [one, two]\n---\nThe same tags, so the observer compares them.\n`);
    writeFileSync(join(root, 'note.txt'), 'A note to take in');
    const off = { enabled: false };
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
      { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const listen = vi.spyOn(Server.prototype, 'listen');
    createServer(root, 0); // 0 picks a free port
    server = listen.mock.contexts[0] as Server;
    await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
  });
  beforeEach(() => { usedKeys.length = 0; });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close' }, body: JSON.stringify(body) });

  it('is used for it', async () => {
    await post('/api/ingest', { source: join(root, 'note.txt') });
    expect(usedKeys).toEqual(['for-ingest']);
    usedKeys.length = 0;
    await post('/api/observer/run', {});
    expect([...new Set(usedKeys)]).toEqual(['for-observer']);
  });

  it('is really tested, or the answer says that it was not', async () => {
    const test = async (provider: string) => (await post('/api/config/test-provider', { provider, apiKey: 'typed' })).json();
    expect(await test('anthropic')).toEqual({ status: 'error', error: 'no answer in this test' });
    for (const other of ['openai', 'google', 'ollama']) expect(await test(other)).toMatchObject({ status: 'error', error: expect.stringContaining('Not tested') });
    expect(usedKeys).toEqual(['typed']); // only its own company got it
  });
});
