import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stands in for playwright and the app. With FAKE_APP=broken, clicks succeed but nothing ever opens.
const FAKE_PLAYWRIGHT = `
const works = process.env.FAKE_APP === 'works';
let menuOpen = false;
const menu = { getBoundingClientRect: () => ({ width: 160, height: 90, right: 200 }) };
const slackCard = {
  querySelector: (sel) => (sel === '.conn-card-name' ? { textContent: 'Slack' } : { click() {} }),
};
function find(sel) {
  if (sel === '.conn-card') return [slackCard];
  if (sel.includes('.ctx-menu')) return menuOpen ? [menu] : [];
  return [];
}
globalThis.window = { innerWidth: 1400, innerHeight: 900, openPage: works ? () => {} : undefined };
globalThis.document = {
  title: '',
  activeElement: null,
  querySelectorAll: find,
  querySelector: (sel) => find(sel)[0] ?? null,
};
globalThis.location = { href: '' };
const nothing = async () => {};
const page = {
  on: () => {},
  goto: async () => { menuOpen = false; },
  click: async (sel, opts) => { if (opts.button === 'right') menuOpen = works; },
  evaluate: async (fn, arg) => fn(arg),
  waitForTimeout: nothing,
  screenshot: nothing,
  setViewportSize: nothing,
  keyboard: { press: nothing, type: nothing },
};
export const chromium = {
  launch: async () => ({
    newContext: async () => ({ newPage: async () => page }),
    close: nothing,
  }),
};
`;

describe('vibe-audit when nothing opens', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wikimem-vibe-open-'));
    cpSync(join(process.cwd(), 'scripts'), join(dir, 'scripts'), { recursive: true });
    const fake = join(dir, 'node_modules', 'playwright');
    mkdirSync(fake, { recursive: true });
    writeFileSync(join(fake, 'package.json'), '{"name":"playwright","type":"module","main":"index.js"}');
    writeFileSync(join(fake, 'index.js'), FAKE_PLAYWRIGHT);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function audit(app: string) {
    const out = join(dir, 'out');
    const run = spawnSync(process.execPath, [join(dir, 'scripts', 'vibe-audit.mjs'), 't'], {
      cwd: dir,
      env: { ...process.env, WIKIMEM_AUDIT_OUT: out, FAKE_APP: app },
      encoding: 'utf-8',
    });
    const summary = JSON.parse(readFileSync(join(out, 'vibe-audit-t.json'), 'utf-8')) as {
      report: { id: string; ok: boolean }[];
    };
    return { status: run.status, failed: summary.report.filter((r) => !r.ok).map((r) => r.id) };
  }

  it('fails the page and context menu checks', () => {
    const { status, failed } = audit('broken');
    expect(failed).toEqual([
      'page-concept',
      'page-entity',
      'page-tarch',
      'context-menu-rightclick',
      'breakpoint-desktop',
      'breakpoint-tablet',
      'breakpoint-mobile',
    ]);
    expect(status).toBe(1);
  });

  it('passes when they all open', () => {
    expect(audit('works')).toEqual({ status: 0, failed: [] });
  });
});
