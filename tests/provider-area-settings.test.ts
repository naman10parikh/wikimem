import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerAddSourceCommand } from '../src/cli/commands/add-source.js';
import { registerAskCommand } from '../src/cli/commands/ask.js';
import { configForArea } from '../src/providers/index.js';

describe('per-area model settings', () => {
  let root: string;
  let requests: Array<{ url: string; model: string }>;

  function writeConfig(lines: string[]): void {
    writeFileSync(join(root, 'config.yaml'), `${lines.join('\n')}\n`, 'utf-8');
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-area-'));
    mkdirSync(join(root, 'wiki'));
    mkdirSync(join(root, 'raw'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'index.md'), '---\ntitle: Wiki Index\n---\n\n# Wiki Index\n\n## Sources\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'log.md'), '---\ntitle: Wiki Log\n---\n\n# Wiki Log\n', 'utf-8');
    writeConfig([
      'provider: ollama',
      'model: shared-model',
      'ingest_model: ollama/ingest-model',
      'ingest_base_url: http://ingest.test',
      'query_model: query-model',
      'query_base_url: http://query.test',
    ]);
    requests = [];
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const { model } = JSON.parse(init.body) as { model: string };
      requests.push({ url: String(url), model });
      return new Response(JSON.stringify({ message: { content: 'An answer.' }, model }), { status: 200 });
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  async function ask(...extra: string[]): Promise<void> {
    const program = new Command();
    registerAskCommand(program);
    await program.parseAsync(['ask', 'What is new?', '--vault', root, ...extra], { from: 'user' });
  }

  it('ask uses query_model and query_base_url', async () => {
    await ask();
    expect(requests).toEqual([{ url: 'http://query.test/api/chat', model: 'query-model' }]);
  });

  it('add-source uses ingest_model, without its ollama/ prefix, and ingest_base_url', { timeout: 15000 }, async () => {
    const note = join(root, 'note.txt');
    writeFileSync(note, 'A note about something new.', 'utf-8');
    const program = new Command();
    registerAddSourceCommand(program);
    await program.parseAsync(['add-source', note, '--vault', root], { from: 'user' });
    expect(requests).toEqual([{ url: 'http://ingest.test/api/chat', model: 'ingest-model' }]);
  });

  it('the --model flag still wins', async () => {
    await ask('--model', 'flag-model');
    expect(requests[0]?.model).toBe('flag-model');
  });

  it('keeps the shared model when Settings saved a Claude model in a vault that uses Ollama', async () => {
    writeConfig(['provider: ollama', 'model: shared-model', 'query_model: claude-sonnet-4-20250514']);
    await ask();
    expect(requests[0]?.model).toBe('shared-model');
  });

  it('gives the area key only to the provider it belongs to', () => {
    const single = configForArea({ provider: 'openai', api_key: 'shared', query_api_key: 'area' }, 'query');
    expect(single.api_key).toBe('area');
    expect(single.providers?.keys?.anthropic).toBeUndefined();

    const chain = configForArea(
      { provider: 'openai', api_key: 'shared', query_api_key: 'area', providers: { primary: 'claude' } },
      'query',
    );
    expect(chain.providers?.keys?.anthropic).toBe('area');
    expect(chain.providers?.keys?.openai).toBeUndefined();
    expect(chain.api_key).toBe('shared');

    const otherModel = configForArea(
      { provider: 'openai', api_key: 'shared', query_model: 'claude-sonnet-4-20250514', query_api_key: 'area' },
      'query',
    );
    expect(otherModel.model).toBeUndefined();
    expect(otherModel.api_key).toBe('shared');
    expect(otherModel.providers?.keys?.openai).toBeUndefined();
  });
});
