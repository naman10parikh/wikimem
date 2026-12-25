import { describe, it, expect } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { ClaudeProvider } from '../src/providers/claude.js';

function providerFailingWith(status: number, type: string, message: string): ClaudeProvider {
  const provider = new ClaudeProvider(undefined, 'test-key');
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
});
