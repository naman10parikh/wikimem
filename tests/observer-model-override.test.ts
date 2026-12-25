import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { AutomationScheduler } from '../src/core/scheduler.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';

const { createProvider } = vi.hoisted(() => ({
  createProvider: vi.fn((_config: unknown, _opts?: { model?: string }) => ({
    name: 'stub',
    chat: async () => ({ content: 'NO_CONTRADICTION', model: 'stub', tokensUsed: { input: 0, output: 0 } }),
    isAvailable: async () => true,
  })),
}));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createProviderFromUserConfig: createProvider,
}));

let root = '';

/** The distinct models the run asked for; undefined is the vault's main model. */
function modelsUsed(): Array<string | undefined> {
  return [...new Set(createProvider.mock.calls.map(([, opts]) => opts?.model))];
}

async function nightlyRun(configYaml: string): Promise<void> {
  writeFileSync(join(root, 'config.yaml'), configYaml);
  const log = await new AutomationScheduler(getVaultConfig(root)).triggerRun('observer');
  expect(log.result).toBe('success');
}

describe('observer_model outside the observe command', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-observer-saved-model-'));
    createProvider.mockClear();
    // A shared tag and a summary each, so the contradiction check calls the model
    for (const name of ['one', 'two']) {
      writeWikiPage(join(getVaultConfig(root).wikiDir, `${name}.md`), `Short text about ${name}.`, {
        title: name,
        tags: ['shared'],
        summary: `A summary of the page called ${name}`,
      });
    }
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('is used by the scheduled run', async () => {
    await nightlyRun('provider: openai\nobserver_model: gpt-4o-mini\n');
    expect(modelsUsed()).toEqual(['gpt-4o-mini']);
  });

  it('reaches Ollama without the prefix of the Settings list', async () => {
    await nightlyRun('provider: ollama\nobserver_model: ollama/mistral\n');
    expect(modelsUsed()).toEqual(['mistral']);
  });

  it.each(['claude-sonnet-4-20250514', 'gemini-2.0-flash'])('is skipped when no Ollama vault can run it: %s', async (model) => {
    await nightlyRun(`provider: ollama\nobserver_model: ${model}\n`);
    expect(modelsUsed()).toEqual([undefined]);
  });

  it('gives way to the model the caller names', async () => {
    writeFileSync(join(root, 'config.yaml'), 'provider: openai\nobserver_model: gpt-4o-mini\n');
    await runObserver(getVaultConfig(root), { model: 'picked-model' });
    expect(modelsUsed()).toEqual(['picked-model']);
  });
});
