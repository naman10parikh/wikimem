import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const fake = vi.hoisted(() => ({ home: '' }));
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => fake.home,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (fake.home) rmSync(fake.home, { recursive: true, force: true });
});

describe('checkForUpdates', () => {
  it('keeps the update notice off stdout', async () => {
    const { tmpdir } = await import('node:os');
    fake.home = mkdtempSync(join(tmpdir(), 'wikimem-home-'));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ version: '999.0.0' }), { status: 200 }));
    const out = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { checkForUpdates } = await import('../src/core/update-checker.js');
    await checkForUpdates();

    expect(out).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('999.0.0'));
  });
});
