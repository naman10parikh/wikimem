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

  it('keeps the default fallbacks when fallback is not set', () => {
    const provider = createProviderFromUserConfig({ providers: { primary: 'ollama' } });
    expect(provider.name).toBe('chain:ollama→openai');
  });
});
