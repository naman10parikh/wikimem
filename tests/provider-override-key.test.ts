import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createProviderFromUserConfig } from '../src/providers/index.js';

function keyOf(provider: unknown): string | undefined {
  return (provider as { resolvedApiKey?: string }).resolvedApiKey;
}

describe('provider override and config keys', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'openai-env-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not hand the Claude api_key to OpenAI', () => {
    const provider = createProviderFromUserConfig(
      { provider: 'claude', api_key: 'anthropic-config-key' },
      { providerOverride: 'openai' },
    );
    expect(keyOf(provider)).toBe('openai-env-key');
  });

  it('still uses api_key when the override names the configured provider', () => {
    const provider = createProviderFromUserConfig(
      { provider: 'openai', api_key: 'openai-config-key' },
      { providerOverride: 'openai' },
    );
    expect(keyOf(provider)).toBe('openai-config-key');
  });
});
