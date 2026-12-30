import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectorManager } from '../src/core/connectors.js';

describe.skipIf(process.platform === 'win32')('the file with the connectors, whose addresses may hold a token', () => {
  let vault: string;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-connector-mode-'));
  });

  afterEach(() => {
    rmSync(vault, { recursive: true, force: true });
  });

  it('can be read by its owner only, also when it was open before', () => {
    const list = join(vault, '.wikimem-connectors.json');
    const add = () =>
      new ConnectorManager(vault).add({
        type: 'git-repo', name: 'plans', path: vault, url: 'https://user:token@example.com/plans.git', autoSync: false,
      });

    add();
    expect(statSync(list).mode & 0o777).toBe(0o600);

    rmSync(list);
    writeFileSync(list, '[]', { mode: 0o644 });
    add();
    expect(statSync(list).mode & 0o777).toBe(0o600);
  });
});
