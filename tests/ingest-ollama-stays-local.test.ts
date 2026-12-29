/** The words, pictures and sound of a vault on Ollama stay on this computer, also when keys for cloud APIs are in the environment */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sent } = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  static NotFoundError = class extends Error {};
  messages = { create: async () => { sent.push('anthropic'); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'A cat' }], usage: { input_tokens: 0, output_tokens: 0 } }; } };
} }));
// No Whisper and no ffmpeg on this computer
vi.mock('node:child_process', async (original) => ({ ...(await original<typeof import('node:child_process')>()), spawnSync: () => ({ status: 1 }), execSync: () => { throw new Error('not installed'); } }));
import { ingestSource } from '../src/core/ingest.js';
import { getVaultConfig } from '../src/core/vault.js';
import { runKarp003 } from '../src/core/observer-patterns/karp-003-categorize.js';
import { runKarp007 } from '../src/core/observer-patterns/karp-007-summary.js';

let root: string;
beforeEach(() => {
  sent.length = 0;
  root = mkdtempSync(join(tmpdir(), 'wikimem-stays-local-'));
  for (const folder of ['wiki', 'raw']) mkdirSync(join(root, folder));
  for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'DEEPGRAM_API_KEY']) vi.stubEnv(key, 'made-up');
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(new URL(url).pathname === '/api/chat' ? 'ollama' : new URL(url).hostname);
    return new Response(JSON.stringify({ message: { content: '{}' } }));
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

/** Takes in one file and returns who got it */
async function takeIn(name: string, provider: string, config = ''): Promise<string[]> {
  writeFileSync(join(root, 'config.yaml'), config);
  writeFileSync(join(root, 'raw', name), 'not a real recording');
  const model = { name: provider, chat: async () => ({ content: '[]', model: 'none', tokensUsed: { input: 0, output: 0 } }), isAvailable: async () => true };
  await ingestSource(join(root, 'raw', name), getVaultConfig(root), model, { verbose: false }).catch(() => undefined);
  return sent;
}

describe('a picture or a sound file', () => {
  it.each(['ollama', 'chain:ollama', 'chain:ollama→openai'])('stays here in a vault on %s', async (provider) => {
    expect(await takeIn('cat.png', provider)).toEqual([]);
    expect(await takeIn('talk.mp3', provider)).toEqual([]);
  });

  it('goes to the companies whose keys are there in a cloud vault, as before', async () => {
    expect(await takeIn('cat.png', 'claude')).toContain('anthropic');
    expect(await takeIn('talk.mp3', 'claude')).toContain('api.openai.com');
  });

  it('stays here in any vault that switched on Whisper, when it is sound', async () => {
    expect(await takeIn('talk.mp3', 'claude', 'processing:\n  audio:\n    enabled: true\n    provider: whisper\n')).toEqual([]);
    expect(await takeIn('talk-2.mp3', 'claude', 'processing:\n  audio:\n    enabled: false\n    provider: whisper\n')).toContain('api.openai.com');
  });
});

it('the passes of the observer ask the provider of the vault', async () => {
  writeFileSync(join(root, 'config.yaml'), 'provider: ollama\n');
  const wiki = join(root, 'wiki');
  writeFileSync(join(wiki, 'thing.md'), `---\ntitle: Thing\n---\n\n${'Words that fit no category at all. '.repeat(30)}\n`);
  await runKarp003([join(wiki, 'thing.md')], { dryRun: true });
  await runKarp007(root, wiki, [join(wiki, 'thing.md')], new Map());
  expect(new Set(sent)).toEqual(new Set(['ollama']));
});
