import { describe, it, expect } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { ClaudeProvider } from '../src/providers/claude.js';
import { createProviderChain } from '../src/providers/index.js';

function providerFailingWith(status: number, type: string, message: string, model?: string): ClaudeProvider {
  const provider = new ClaudeProvider(model, 'test-key');
  const error = Anthropic.APIError.generate(status, { type: 'error', error: { type, message } }, undefined, {});
  const client = { messages: { create: async () => { throw error; } } };
  (provider as unknown as { client: unknown }).client = client;
  return provider;
}

const messages = [{ role: 'user' as const, content: 'hello' }];

describe('ClaudeProvider error messages', () => {
  it('keeps the real reason when a token count contains 401 or 429', async () => {
    const has401 = providerFailingWith(400, 'invalid_request_error', 'prompt is too long: 214015 tokens > 200000 maximum');
    await expect(has401.chat(messages)).rejects.toThrow('prompt is too long');

    const has429 = providerFailingWith(400, 'invalid_request_error', 'prompt is too long: 242900 tokens > 200000 maximum');
    await expect(has429.chat(messages)).rejects.toThrow('prompt is too long');
  });

  it('still explains a bad key and a rate limit', async () => {
    const badKey = providerFailingWith(401, 'authentication_error', 'invalid x-api-key');
    await expect(badKey.chat(messages)).rejects.toThrow('API key is invalid or expired');

    const limited = providerFailingWith(429, 'rate_limit_error', 'slow down');
    await expect(limited.chat(messages)).rejects.toThrow('rate limit exceeded');
  });

  it('names a saved model that Anthropic no longer has, and the one to use now', async () => {
    const { defaultModel } = new ClaudeProvider(undefined, 'test-key') as unknown as { defaultModel: string };
    const retired = providerFailingWith(404, 'not_found_error', 'model: claude-old', 'claude-old');
    const message = await retired.chat(messages).catch((error: Error) => error.message);
    expect(message).toContain('"claude-old"');
    expect(message).toContain(defaultModel);
    expect(message).toContain('config.yaml');
  });

  it('does not go on to another provider with such a model', async () => {
    const chain = createProviderChain({ primary: 'claude', fallback: ['openai'], keys: { anthropic: 'test-key', openai: 'test-key' }, model: 'claude-old' });
    const { providers } = chain as unknown as { providers: Array<Pick<ClaudeProvider, 'chat'>> };
    providers[0] = providerFailingWith(404, 'not_found_error', 'model: claude-old', 'claude-old');
    providers[1] = { chat: async () => ({ content: 'from OpenAI', model: 'gpt-4o', tokensUsed: { input: 0, output: 0 } }) };
    await expect(chain.chat(messages)).rejects.toThrow('"claude-old"');
    providers[0] = providerFailingWith(529, 'overloaded_error', 'Overloaded');
    expect((await chain.chat(messages)).content).toBe('from OpenAI');
  });
});
