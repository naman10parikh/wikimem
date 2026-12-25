import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for playwright, so no browser or network is needed.
const FAKE_PLAYWRIGHT = `
const mode = process.env.FAKE_MODE;
const page = {
  goto: async () => { if (mode === 'no-app') throw new Error('connection refused'); },
  waitForTimeout: async () => {},
  addScriptTag: async () => {},
  evaluate: async () => (mode === 'axe-fails' ? { error: 'TypeError: axe broke' } : { violations: [] }),
};
exports.chromium = { launch: async () => ({ newPage: async () => page, close: async () => {} }) };
`;

describe('run-axe', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-axe-'));
    copyFileSync(join(process.cwd(), 'run-axe.cjs'), join(dir, 'run-axe.cjs'));
    const fake = join(dir, 'node_modules', 'playwright');
    mkdirSync(fake, { recursive: true });
    writeFileSync(join(fake, 'package.json'), '{"name":"playwright","main":"index.cjs"}');
    writeFileSync(join(fake, 'index.cjs'), FAKE_PLAYWRIGHT);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function runAxe(mode: string) {
    return spawnSync(process.execPath, [join(dir, 'run-axe.cjs'), join(dir, 'out.json')], {
      cwd: dir,
      env: { ...process.env, FAKE_MODE: mode },
      encoding: 'utf-8',
    });
  }

  it('exits 1 when the app does not load', () => {
    const run = runAxe('no-app');
    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain('Violations:');
    expect(run.stderr).toContain('connection refused');
  });

  it('exits 1 when axe fails', () => {
    const run = runAxe('axe-fails');
    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain('Violations:');
    expect(run.stderr).toContain('axe broke');
  });

  it('exits 0 when axe finds nothing', () => {
    const run = runAxe('clean');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('Violations: 0');
  });
});
