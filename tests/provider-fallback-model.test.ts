import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createProviderFromUserConfig } from '../src/providers/index.js';
import type { UserConfig } from '../src/core/config.js';

let sentModel: string | undefined;

async function ask(config: UserConfig): Promise<void> {
  await createProviderFromUserConfig(config).chat([{ role: 'user', content: 'hello' }]);
}

describe('model in a provider chain', () => {
  beforeEach(() => {
    sentModel = undefined;
    // No Claude key, so the chain goes straight to the fallback
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sentModel = (JSON.parse(init.body) as { model: string }).model;
      return new Response(JSON.stringify({ message: { content: 'ok' }, model: sentModel }), { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('does not send the primary model to a fallback', async () => {
    await ask({ model: 'model-for-claude', providers: { primary: 'claude', fallback: ['ollama'] } });
    expect(sentModel).toBeTruthy();
    expect(sentModel).not.toBe('model-for-claude');
  });

  it('sends the configured model to the primary', async () => {
    await ask({ model: 'my-local-model', providers: { primary: 'ollama', fallback: [] } });
    expect(sentModel).toBe('my-local-model');
  });
});
