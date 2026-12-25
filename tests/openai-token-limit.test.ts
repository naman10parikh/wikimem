import { describe, it, expect } from 'vitest';
import { createProvider } from '../src/providers/index.js';

describe('OpenAI token limit', () => {
  it('is sent in the field that every chat model accepts', async () => {
    let sent: Record<string, unknown> = {};
    const provider = createProvider('openai', { model: 'some-model', apiKey: 'test-key' });
    // Replace the SDK client, so nothing leaves the machine
    Object.assign(provider, {
      client: {
        chat: {
          completions: {
            create: async (params: Record<string, unknown>) => {
              sent = params;
              return { choices: [{ message: { content: 'ok' } }], model: 'some-model' };
            },
          },
        },
      },
    });

    await provider.chat([{ role: 'user', content: 'hello' }], { maxTokens: 512 });

    expect(sent['max_completion_tokens']).toBe(512);
    expect(sent).not.toHaveProperty('max_tokens');
  });
});
