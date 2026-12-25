import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createProviderFromUserConfig } from '../src/providers/index.js';

describe('provider chain with an unknown primary', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'anthropic-env-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses the name instead of using Claude', () => {
    expect(() => createProviderFromUserConfig({ providers: { primary: 'olama', fallback: [] } })).toThrow('olama');
  });

  it('still accepts the other names of a known provider', () => {
    const provider = createProviderFromUserConfig({ providers: { primary: 'anthropic', fallback: [] } });
    expect(provider.name).toBe('chain:claude');
  });
});
