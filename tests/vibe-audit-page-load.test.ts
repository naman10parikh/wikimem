import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for playwright: the first page load logs one console error, and nothing else does.
const FAKE_PLAYWRIGHT = `
const handlers = {};
let loads = 0;
globalThis.window = { innerWidth: 1400, innerHeight: 900, openPage: () => {} };
globalThis.document = { title: '', activeElement: null, querySelector: () => null, querySelectorAll: () => [] };
globalThis.location = { href: '' };
const nothing = async () => {};
const page = {
  on: (event, fn) => { handlers[event] = fn; },
  goto: async () => {
    loads += 1;
    if (loads === 1) handlers.console({ type: () => 'error', text: () => 'broke on load' });
  },
  evaluate: async (fn, arg) => fn(arg),
  waitForTimeout: nothing,
  click: nothing,
  screenshot: nothing,
  setViewportSize: nothing,
  keyboard: { press: nothing, type: nothing },
};
export const chromium = {
  launch: async () => ({
    newContext: async () => ({ newPage: async () => page, pages: () => [page] }),
    close: nothing,
  }),
};
`;

describe('vibe-audit page load', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-vibe-load-'));
    cpSync(join(process.cwd(), 'scripts'), join(dir, 'scripts'), { recursive: true });
    const fake = join(dir, 'node_modules', 'playwright');
    mkdirSync(fake, { recursive: true });
    writeFileSync(join(fake, 'package.json'), '{"name":"playwright","type":"module","main":"index.js"}');
    writeFileSync(join(fake, 'index.js'), FAKE_PLAYWRIGHT);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports a console error logged while the page loads', () => {
    const out = join(dir, 'out');
    const run = spawnSync(process.execPath, [join(dir, 'scripts', 'vibe-audit.mjs'), 't'], {
      cwd: dir,
      env: { ...process.env, WIKIMEM_AUDIT_OUT: out },
      encoding: 'utf-8',
    });

    const summary = JSON.parse(readFileSync(join(out, 'vibe-audit-t.json'), 'utf-8'));
    expect(summary.surfacesWithErrors).toBe(1);
    expect(run.stdout).toContain('broke on load');
    expect(run.status).toBe(1);
  });
});
