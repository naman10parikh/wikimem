import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processImage } from '../src/processors/image.js';
import { createProviderFromUserConfig } from '../src/providers/index.js';
import { createServer } from '../src/web/server.js';

interface ClaudeRequest {
  model: string;
  max_tokens: number;
  stream?: boolean;
  messages: Array<{ role: string }>;
}

interface StreamEvent {
  type: string;
  token?: string;
  message?: string;
}

type Block = Record<string, string>;

const RETIRED = /^claude-(3-|sonnet-4-20250514|sonnet-4-5-20250929|opus-4-20250514|opus-4-1-20250805)/;
const THINKS = /^claude-(sonnet|opus|haiku)-5/;
const CURRENT = 'claude-sonnet-5-6';
const ANSWER = 'The moon pulls the sea.';
const ANSWER_TOKENS = 200;

let claude: Server;
let root = '';
let web = '';
let asked: ClaudeRequest[] = [];
let thinkingTokens = 0;
let declinesWith = '';

/** Answers as the Claude API does. The 5.x models think before they write, and that is paid from max_tokens */
function answer(body: ClaudeRequest): { status: number; json: Record<string, unknown>; content: Block[] } {
  const refuse = (status: number, type: string, message: string) => ({
    status, json: { type: 'error', error: { type, message } }, content: [],
  });
  if (RETIRED.test(body.model)) return refuse(404, 'not_found_error', `model: ${body.model}`);
  const unsupported = ['temperature', 'top_p', 'top_k', 'tool_choice', 'thinking'].filter((field) => field in body);
  if (body.messages.at(-1)?.role !== 'user') unsupported.push('prefill');
  if (unsupported.length > 0) return refuse(400, 'invalid_request_error', `not supported: ${unsupported.join(', ')}`);

  const thinking = THINKS.test(body.model) ? thinkingTokens : 0;
  const fits = body.max_tokens >= thinking + ANSWER_TOKENS;
  const content: Block[] = thinking > 0 ? [{ type: 'thinking', thinking: '', signature: 'c2lnbmF0dXJl' }] : [];
  if (declinesWith) content.push({ type: 'text', text: 'The moon' });
  else if (fits) content.push({ type: 'text', text: ANSWER });
  return {
    status: 200,
    content,
    json: {
      id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content,
      stop_reason: declinesWith || (fits ? 'end_turn' : 'max_tokens'),
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: fits ? thinking + ANSWER_TOKENS : body.max_tokens },
    },
  };
}

function asEventStream({ json, content }: ReturnType<typeof answer>): string {
  const events: Array<{ type: string; [field: string]: unknown }> = [
    { type: 'message_start', message: { ...json, content: [], stop_reason: null } },
    ...content.flatMap((block, index) => [
      { type: 'content_block_start', index, content_block: block['type'] === 'text' ? { ...block, text: '' } : block },
      {
        type: 'content_block_delta', index,
        delta: block['type'] === 'text'
          ? { type: 'text_delta', text: block['text'] }
          : { type: 'signature_delta', signature: block['signature'] },
      },
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason: json['stop_reason'], stop_sequence: null }, usage: json['usage'] },
    { type: 'message_stop' },
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createNetServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });
}

async function waitUntilUp(url: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('server did not start');
}

function post(path: string, body: Record<string, string>): Promise<Response> {
  return fetch(`${web}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Asks as the web page does, and returns every event of the stream */
async function askOnThePage(model?: string): Promise<StreamEvent[]> {
  const res = await post('/api/query-stream', { question: 'What pulls the tides?', ...(model ? { model } : {}) });
  return (await res.text()).split('\n\n').filter(Boolean).map((line) => JSON.parse(line.replace('data: ', '')) as StreamEvent);
}

const textOf = (events: StreamEvent[]): string => events.map((e) => e.token ?? '').join('');

describe('Claude requests on the models on sale now', () => {
  beforeAll(async () => {
    claude = createHttpServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        const body = JSON.parse(raw) as ClaudeRequest;
        asked.push(body);
        const reply = answer(body);
        const streams = body.stream && reply.status === 200;
        res.writeHead(reply.status, { 'Content-Type': streams ? 'text/event-stream' : 'application/json' });
        res.end(streams ? asEventStream(reply) : JSON.stringify(reply.json));
      });
    });
    await new Promise<void>((up) => claude.listen(0, '127.0.0.1', up));
    vi.stubEnv('ANTHROPIC_BASE_URL', `http://127.0.0.1:${(claude.address() as AddressInfo).port}`);
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-value');

    root = mkdtempSync(join(tmpdir(), 'wikimem-claude-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    mkdirSync(join(root, '.wikimem'), { recursive: true });
    writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify({
      automations: {
        'connector-sync': { enabled: false },
        'pipeline-watcher': { enabled: false },
        observer: { enabled: false },
      },
    }), 'utf-8');
    writeFileSync(join(root, 'wiki', 'tides.md'), '---\ntitle: Tides\n---\nWhat pulls the tides.\n', 'utf-8');
    const port = await freePort();
    web = `http://127.0.0.1:${port}`;
    createServer(root, port);
    await waitUntilUp(`${web}/api/status`);
  });

  beforeEach(() => {
    asked = [];
    thinkingTokens = 4000;
    declinesWith = '';
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    claude.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('a user who sets no model gets an answer', async () => {
    const reply = await createProviderFromUserConfig({}).chat([{ role: 'user', content: 'Why are there tides?' }]);
    expect(reply.content).toBe(ANSWER);
  });

  it('a model set by name is sent as it is', async () => {
    const provider = createProviderFromUserConfig({ model: 'claude-haiku-4-5-20251001' });
    expect((await provider.chat([{ role: 'user', content: 'Why are there tides?' }])).content).toBe(ANSWER);
    expect(asked[0]!.model).toBe('claude-haiku-4-5-20251001');
  });

  it('a one-word answer survives the thinking before it', async () => {
    const provider = createProviderFromUserConfig({ model: CURRENT });
    const reply = await provider.chat([{ role: 'user', content: 'One word, please.' }], { maxTokens: 10, temperature: 0 });
    expect(reply.content).toBe(ANSWER);
  });

  it('tells a reply that was cut off from a whole one', async () => {
    const provider = createProviderFromUserConfig({ model: CURRENT });
    const ask = () => provider.chat([{ role: 'user', content: 'Rewrite this page.' }], { maxTokens: 4096 });
    expect((await ask()).cutOff).toBe(false);
    thinkingTokens = 60_000;
    expect((await ask()).cutOff).toBe(true);
  });

  it.each(['refusal', 'schema_enforcement_failed'])('a reply that stops with %s is an error, not half an answer', async (reason) => {
    declinesWith = reason;
    const provider = createProviderFromUserConfig({ model: CURRENT });
    await expect(provider.chat([{ role: 'user', content: 'Why are there tides?' }])).rejects.toThrow(`stop reason: ${reason}`);
  });

  it('an image gets a description', async () => {
    const file = join(root, 'chart.png');
    writeFileSync(file, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    expect((await processImage(file)).description).toBe(ANSWER);
  });

  it('an image that Claude declines says so on its page', async () => {
    declinesWith = 'refusal';
    const file = join(root, 'declined.png');
    writeFileSync(file, Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'));
    expect((await processImage(file)).markdown).toContain('stop reason: refusal');
  });

  it('the web page streams an answer when it sends no model', async () => {
    const events = await askOnThePage();
    expect(events.find((e) => e.type === 'error')?.message).toBeUndefined();
    expect(textOf(events)).toBe(ANSWER);
  });

  it('the web page streams the answer that comes after the thinking', async () => {
    expect(textOf(await askOnThePage(CURRENT))).toBe(ANSWER);
  });

  it('the web page says so when Claude declines the question', async () => {
    declinesWith = 'refusal';
    const last = (await askOnThePage(CURRENT)).at(-1);
    expect(last).toMatchObject({ type: 'error', message: expect.stringContaining('stop reason: refusal') });
  });

  it('the connection test accepts a good key', async () => {
    const res = await post('/api/config/test-provider', { provider: 'claude', apiKey: 'test-value' });
    expect(await res.json()).toEqual({ status: 'ok', provider: 'claude' });
  });
});
