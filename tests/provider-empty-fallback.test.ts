import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createProviderFromUserConfig } from '../src/providers/index.js';

describe('provider chain fallback list', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'openai-env-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('adds no provider when fallback is an empty list', () => {
    const provider = createProviderFromUserConfig({ providers: { primary: 'ollama', fallback: [] } });
    expect(provider.name).toBe('chain:ollama');
  });

  it('keeps a local vault local when fallback is not set', () => {
    const provider = createProviderFromUserConfig({ providers: { primary: 'ollama' } });
    expect(provider.name).toBe('chain:ollama');
  });

  // YAML reads "fallback:" as null, "fallback: openai" as a string, and an empty line of the list as [null]
  it.each([[null, 'chain:ollama'], [[null], 'chain:ollama'], ['openai', 'chain:ollama→openai'], [['openai'], 'chain:ollama→openai']])(
    'understands what a person can write there: %j', (fallback, chain) => {
      const provider = createProviderFromUserConfig({ providers: { primary: 'ollama', fallback: fallback as string[] } });
      expect(provider.name).toBe(chain);
    });
});
