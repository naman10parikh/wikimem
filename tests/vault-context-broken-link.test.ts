import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('vault-context hook', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-hook-'));
    mkdirSync(join(vault, 'wiki', 'concepts'), { recursive: true });
    writeFileSync(join(vault, 'config.yaml'), '');
    writeFileSync(join(vault, 'wiki', 'index.md'), '# Index\n');
    writeFileSync(join(vault, 'wiki', 'concepts', 'a.md'), '# A\n');
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
  });

  it('still describes the vault when a link under wiki/ is broken', () => {
    symlinkSync(join(vault, 'missing.md'), join(vault, 'wiki', 'gone.md'));

    const run = spawnSync(process.execPath, [join(process.cwd(), 'hooks', 'vault-context.mjs')], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: vault },
      encoding: 'utf-8',
    });

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('WikiMem vault with 2 wiki pages');
  });
});
