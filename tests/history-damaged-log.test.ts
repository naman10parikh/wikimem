import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listSnapshots, recordSnapshot } from '../src/core/history.js';
import { getVaultConfig } from '../src/core/vault.js';

describe('history with a damaged log', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-history-damaged-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the damaged log when it records the next snapshot', () => {
    const config = getVaultConfig(root);
    writeFileSync(config.indexPath, 'index v1');
    const first = recordSnapshot(config, 'manual', 'v1');

    const historyDir = join(root, '.wikimem', 'history');
    const logPath = join(historyDir, 'log.json');
    writeFileSync(logPath, readFileSync(logPath, 'utf-8').slice(0, -5));

    const second = recordSnapshot(config, 'manual', 'v2');

    expect(listSnapshots(config).map((e) => e.id)).toEqual([second.id]);
    const files = readdirSync(historyDir)
      .map((name) => join(historyDir, name))
      .filter((path) => statSync(path).isFile());
    expect(files.some((path) => readFileSync(path, 'utf-8').includes(first.id))).toBe(true);
    expect(files.some((path) => path.endsWith('.tmp'))).toBe(false);
  });
});
