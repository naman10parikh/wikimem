import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createProviderFromUserConfig } from '../src/providers/index.js';
import type { UserConfig } from '../src/core/config.js';

let sentModel: string | undefined;

async function askOllama(config: UserConfig, model?: string): Promise<void> {
  const provider = createProviderFromUserConfig(config, { providerOverride: 'ollama', model });
  await provider.chat([{ role: 'user', content: 'hello' }]);
}

describe('provider override and config model', () => {
  beforeEach(() => {
    sentModel = undefined;
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sentModel = (JSON.parse(init.body) as { model: string }).model;
      return new Response(JSON.stringify({ message: { content: 'ok' }, model: sentModel }), { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not send the configured model to a different provider', async () => {
    await askOllama({ provider: 'claude', model: 'model-for-claude' });
    expect(sentModel).toBeTruthy();
    expect(sentModel).not.toBe('model-for-claude');
  });

  it('keeps the configured model when the provider is the same', async () => {
    await askOllama({ provider: 'ollama', model: 'my-local-model' });
    expect(sentModel).toBe('my-local-model');
  });

  it('keeps a model given on the command line', async () => {
    await askOllama({ provider: 'claude', model: 'model-for-claude' }, 'chosen-model');
    expect(sentModel).toBe('chosen-model');
  });
});
