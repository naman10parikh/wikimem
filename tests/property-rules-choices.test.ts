/**
 * Rules for what leaves this computer: who gets a question and with which key, and what a published site shows.
 * The seed is fixed, so a failure repeats.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

// Stand-ins for the companies: each request is noted, and nothing leaves this computer
const { sent, answers } = vi.hoisted(() => ({ sent: [] as Array<{ to: string; key?: string; model?: string }>, answers: { fail: false } }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  static NotFoundError = class extends Error {};
  key?: string;
  constructor({ apiKey }: { apiKey?: string }) { this.key = apiKey; }
  note({ model }: { model: string }) {
    sent.push({ to: 'claude', key: this.key, model });
    if (answers.fail) throw new Error('529 overloaded');
    return { stop_reason: 'end_turn', content: [], model, usage: { input_tokens: 0, output_tokens: 0 }, async *[Symbol.asyncIterator]() { /* no words */ } };
  }
  messages = { create: async (body: { model: string }) => this.note(body),
    stream: async (body: { model: string }) => ({ ...this.note(body), finalMessage: async () => ({ stop_reason: 'end_turn' }) }) };
} }));
vi.mock('openai', () => ({ default: class {
  key?: string;
  constructor({ apiKey }: { apiKey?: string }) { this.key = apiKey; }
  chat = { completions: { create: async ({ model, max_tokens }: { model: string; max_tokens?: number }) => {
    sent.push({ to: 'openai', key: this.key, model });
    if (answers.fail) throw new Error('500 no answer');
    if (/^o\d/.test(model) && max_tokens) throw new Error("400 Unsupported parameter: 'max_tokens'"); // as its reasoning models do
    return { choices: [{ message: { content: '' } }], model, async *[Symbol.asyncIterator]() { /* no words */ } };
  } } };
} }));
vi.mock('../src/core/claude-code.js', () => ({ isClaudeCodeAvailable: () => true, getClaudeCodeCostInfo: () => ({}),
  runWithClaudeCode: async () => { sent.push({ to: 'claude-code' }); return 'An answer'; } }));
import type { UserConfig } from '../src/core/config.js';
import { appendLog } from '../src/core/log-manager.js';
import { publishWiki } from '../src/core/publish.js';
import { queryWiki } from '../src/core/query.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import { createProviderFromUserConfig } from '../src/providers/index.js';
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

const root = mkdtempSync(join(tmpdir(), 'wikimem-choices-'));
let server: Server;
let base = '';

beforeAll(async () => {
  for (const folder of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, folder));
  writeFileSync(join(root, 'wiki', 'diary.md'), '---\ntitle: Diary\n---\nPrivate words.\n');
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const network = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    if (!String(url).endsWith('/api/chat')) return network(url, init);
    sent.push({ to: 'ollama', model: (JSON.parse(init.body) as { model: string }).model });
    return new Response(JSON.stringify({ message: { content: 'An answer' } }), { status: answers.fail ? 500 : 200 });
  });
});
beforeEach(() => { sent.length = 0; });
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const COMPANIES = ['claude', 'openai', 'ollama'] as const;
type Company = typeof COMPANIES[number];
const NAMES = { claude: ['claude', 'anthropic'], openai: ['openai', 'gpt'], ollama: ['ollama', 'local'] };
const MODELS = { claude: ['claude-sonnet-5-6', 'claude-opus-4-8'], openai: ['gpt-4o', 'o3-mini'], ollama: ['llama3.1', 'ollama/qwen2.5', 'gpt-oss:20b'] };
const IN_THE_ASK_BOX = ['claude-sonnet-5-6', 'claude-haiku-5-5', 'gpt-4o', 'gpt-4o-mini'];
const AREAS = ['ingest', 'query', 'observer'] as const;
const makerOf = (model: string): Company => (model.startsWith('claude') ? 'claude' : /^(gpt-(?!oss)|o\d)/.test(model) ? 'openai' : 'ollama');

/** A config.yaml as a person and the Settings page make it. Each key says whose it is */
function choices() {
  const own = pick(COMPANIES);
  const other = pick(COMPANIES);
  const config: UserConfig = { model: maybe(pick(MODELS[own])), llm_mode: pick(['claude-code', undefined, undefined, undefined, undefined]) };
  if (random() < 0.6) Object.assign(config, { provider: own === 'claude' ? maybe('claude') : pick(NAMES[own]), api_key: maybe(`${own} key, shared`) });
  else {
    // The fallback can also be an empty line, or one name without a list
    Object.assign(config, { provider: pick(NAMES[other]), api_key: maybe(`${other} key, shared`), providers: { primary: pick(NAMES[own]),
      fallback: maybe(pick([[], ['openai'], ['claude', 'ollama'], null, [null], 'openai'])), keys: { anthropic: maybe('claude key, own line'), openai: maybe('openai key, own line') } } });
  }
  for (const area of AREAS) {
    const model = maybe(pick(MODELS[pick(COMPANIES)]));
    Object.assign(config, { [`${area}_model`]: model, [`${area}_api_key`]: maybe(`${model ? makerOf(model) : own} key, ${area}`) });
  }
  const env = { ANTHROPIC_API_KEY: pick(['', 'claude key, env']), OPENAI_API_KEY: pick(['', 'openai key, env']) };
  return { own, config: JSON.parse(JSON.stringify(config)) as UserConfig, env };
}
const isOwnKey = ({ to, key }: { to: string; key?: string }): boolean => key === undefined || key.startsWith(`${to} key`);

describe('a key and the text of a wiki reach only the company they are for', () => {
  it('for any question from the web page', { timeout: 60_000 }, () => always(() =>
    ({ ...choices(), asked: pick([{}, { model: '' }, { model: pick(IN_THE_ASK_BOX) }, { provider: pick(NAMES[pick(COMPANIES)]) }]) as { model?: string; provider?: string } }),
  async ({ own, config, env, asked }) => {
    sent.length = 0;
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    writeFileSync(join(root, 'config.yaml'), stringify(config));
    const res = await fetch(`${base}/api/query-stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What are my private words?', ...asked }) });
    const said = await res.text();
    const wanted = asked.provider ? COMPANIES.find((c) => NAMES[c].includes(asked.provider!))! : asked.model ? makerOf(asked.model)
      : config.llm_mode === 'claude-code' ? 'claude-code' : own;
    if (sent.some(({ to }) => to !== wanted)) return `sent to ${sent[0]!.to}, not to ${wanted}`;
    if (!sent.every(isOwnKey)) return `${sent[0]!.to} got the ${sent[0]!.key}`;
    if (said.includes('Unsupported parameter')) return said;
    if (sent.some(({ model }) => (asked.model ? model !== asked.model : model && makerOf(model) !== wanted))) return `asked for the model ${sent[0]!.model}`;
    const usable = Object.entries(config).filter(([name]) => !/^(ingest|observer)_/.test(name)); // the other tasks' keys are not for a question
    const hasKey = JSON.stringify([usable, env]).includes(`${wanted} key`) || wanted === 'ollama' || wanted === 'claude-code';
    return sent.length === 1 || (!hasKey && said.includes('API key not found')) || said;
  }));

  it('for any other task, also when a company does not answer and the next one is asked', () => always(() =>
    ({ ...choices(), area: pick(AREAS), fail: pick([true, false]) }), async ({ own, config, env, area, fail }) => {
    sent.length = 0;
    answers.fail = fail;
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    try {
      await createProviderFromUserConfig(config, { area }).chat([{ role: 'user', content: 'Private words' }]);
    } catch (error) {
      // No key, or nobody answers: then nothing may have gone to a wrong company either
      if (error instanceof TypeError) throw error;
    }
    answers.fail = false;
    const named = [config.providers?.fallback ?? []].flat();
    const abroad = sent.find(({ to }) => own === 'ollama' && (to === 'claude' || to === 'openai') && !NAMES[to].some((name) => named.includes(name)));
    if (abroad) return `a vault on Ollama that names no other company sent its text to ${abroad.to}`;
    return sent.every(isOwnKey) || sent.find((one) => !isOwnKey(one));
  }));

  it('and the Ask box leaves the choice to the vault until a person picks a model', () => {
    const page = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');
    expect(/id="query-model"[\s\S]*?<option value="([^"]*)"/.exec(page)?.[1]).toBe('');
    const chosen = /const model = (modelSelect[^;]*);/.exec(page)?.[1];
    expect(new Function('modelSelect', `return ${chosen}`)({ value: '' })).toBeFalsy();
  });
});

describe('a published site shows no question that a person asked, and not where a file of theirs is', () => {
  const vault = getVaultConfig(join(root, 'published'));
  const site = join(root, 'site');
  const model = { name: 'stand-in', chat: async () => ({ content: 'An answer', model: 'none', tokensUsed: { input: 0, output: 0 } }) };
  // The person's words are in no page, so any trace of them on the site comes from somewhere else
  const step = () => pick([
    { asked: `${pick(['Is', 'Why is', 'How ill is'])} ${pick(['Marjorie', 'Osvaldo'])} ${pick(['ill', 'late with the rent', 'leaving the firm'])}?` },
    { took: `${pick(['/Users/pat', 'C:\\Users\\pat'])}/Documents/${pick(['payslip', 'lab results'])}.${pick(['pdf', 'txt'])}` },
  ] as Array<{ asked: string; took?: undefined } | { took: string; asked?: undefined }>);

  it('whatever a person did before', { timeout: 60_000 }, () => always(() => ({
    // A page may be named after a log: only the log itself stays home
    pages: [...new Set(Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(['index.md', 'moon.md', 'concepts/log.md', 'concepts/tides.md', 'log-book.md'])))],
    steps: Array.from({ length: Math.floor(random() * 4) }, step),
    format: pick([['html'], ['rss'], ['json-feed'], ['digest'], ['html', 'rss', 'json-feed', 'digest']]) as Parameters<typeof publishWiki>[1]['format'],
    // The folder can hold the site of an earlier version, which published the log, and a person can move or rename their log
    earlier: pick([[], ['pages/log.html'], ['pages/log-2.html'], ['pages/log.html', 'feed.xml', 'feed.json', 'digest.md', 'digest.html']]),
    logAt: pick(['log.md', 'journal.md', 'archive/log.md']),
  }), async ({ pages, steps, format, earlier, logAt }) => {
    for (const folder of [vault.root, site]) rmSync(folder, { recursive: true, force: true });
    mkdirSync(vault.rawDir, { recursive: true });
    pages.forEach((path, n) => writeWikiPage(join(vault.wikiDir, path), `About number ${n}.`, { title: `Page number ${n}`, sources: ['/Users/pat/notes.txt'] }));
    for (const { asked, took } of steps) {
      if (asked) await queryWiki(asked, vault, model, { fileBack: false });
      else appendLog(vault.logPath, 'ingest | Notes', `Processed ${took}. Created/updated 2 pages.`); // as ingest writes it
    }
    if (existsSync(vault.logPath)) {
      mkdirSync(dirname(join(vault.wikiDir, logAt)), { recursive: true });
      renameSync(vault.logPath, join(vault.wikiDir, logAt));
    }
    for (const path of earlier) {
      mkdirSync(dirname(join(site, path)), { recursive: true });
      writeFileSync(join(site, path), '<span class="category-badge category-log">log</span> Wiki Log [2026-04-11 10:22] query | Is Osvaldo ill?');
    }
    const { pagesPublished } = publishWiki(vault.root, { outDir: site, baseUrl: 'https://example.com', title: 'My notes', description: 'Notes', author: 'Me', format });

    const shown = (readdirSync(site, { recursive: true }) as string[]).map((path) => join(site, path))
      .filter((path) => statSync(path).isFile()).map((path) => readFileSync(path, 'utf-8')).join('\n');
    const leaked = ['Marjorie', 'Osvaldo', 'pat/', 'payslip', 'lab results'].find((word) => shown.includes(word));
    if (leaked) return `the site shows "${leaked}"`;
    return (pagesPublished === pages.length && pages.every((_, n) => shown.includes(`Page number ${n}`))) || 'a page is missing';
  }));
});
