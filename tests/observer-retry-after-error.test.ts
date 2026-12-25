import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runObserver } from '../src/core/observer.js';
import { getVaultConfig } from '../src/core/vault.js';

const ORIGINAL = '---\ntitle: My Notes\n---\n\nA short note.\n';

let root: string;

describe('observe --improve after an outage', () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-retry-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    writeFileSync(join(root, 'config.yaml'), 'provider: ollama\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'notes.md'), ORIGINAL, 'utf-8');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('tries a page again when the last attempt failed with an error', async () => {
    const config = getVaultConfig(root);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed'); }));
    const down = await runObserver(config, { autoImprove: true });
    expect(down.improvements[0]?.error).toBeTruthy();

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: { content: `${ORIGINAL}\nMore about it.` }, model: 'stub', eval_count: 10 }),
    })));
    const up = await runObserver(config, { autoImprove: true });
    expect(up.improvements).toHaveLength(1);
    expect(up.improvements[0]?.improved).toBe(true);
    expect(readFileSync(join(root, 'wiki', 'notes.md'), 'utf-8')).toContain('More about it.');
  });
});
