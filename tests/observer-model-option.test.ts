import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerObserveCommand } from '../src/cli/commands/observe.js';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';

const { createProvider } = vi.hoisted(() => ({
  createProvider: vi.fn((_config: unknown, _opts?: { model?: string }) => ({
    name: 'stub',
    chat: async () => ({ content: '', model: 'stub', tokensUsed: { input: 0, output: 0 } }),
    isAvailable: async () => true,
  })),
}));

vi.mock('../src/providers/index.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createProviderFromUserConfig: createProvider,
}));

let root = '';

/** The distinct models the run asked for. */
function modelsUsed(): Array<string | undefined> {
  return [...new Set(createProvider.mock.calls.map(([, opts]) => opts?.model))];
}

async function observe(configYaml: string, ...args: string[]): Promise<void> {
  writeFileSync(join(root, 'config.yaml'), configYaml);
  const program = new Command();
  registerObserveCommand(program);
  await program.parseAsync(['observe', '--vault', root, ...args], { from: 'user' });
}

describe('observer model option', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-observer-model-'));
    writeFileSync(join(root, 'AGENTS.md'), '# Schema\n');
    createProvider.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    // Shared tag: contradiction check. Two first tags: connection search. Weak pages: improvement.
    for (const [name, first] of [['one', 'alpha'], ['two', 'alpha'], ['three', 'beta'], ['four', 'beta']] as const) {
      writeWikiPage(join(getVaultConfig(root).wikiDir, `${name}.md`), `Short text about ${name}.`, {
        title: name,
        tags: [first, 'shared'],
        summary: `A summary of the page called ${name}`,
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('uses the chosen model for every LLM step', async () => {
    await runObserver(getVaultConfig(root), { model: 'picked-model', autoImprove: true });

    expect(createProvider.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(modelsUsed()).toEqual(['picked-model']);
  });

  it('uses --model before observer_model', async () => {
    await observe('provider: openai\nobserver_model: gpt-4o-mini\n', '--model', 'picked-model');
    expect(modelsUsed()).toEqual(['picked-model']);
  });

  it('uses an observer_model that fits the provider', async () => {
    await observe('provider: openai\nobserver_model: gpt-4o-mini\n');
    expect(modelsUsed()).toEqual(['gpt-4o-mini']);
  });

  it('keeps the main model when observer_model belongs to another provider', async () => {
    await observe('provider: openai\nobserver_model: claude-sonnet-4-20250514\n');
    expect(modelsUsed()).toEqual([undefined]);
  });
});
