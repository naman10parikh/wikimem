import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getObserverReportsDir } from '../src/core/observer.js';
import { getVaultConfig, writeWikiPage } from '../src/core/vault.js';
import { handleObserve } from '../src/mcp-tools-extended.js';

describe('wikimem_observe with a page', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-observe-page-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('scores the page that was asked for, not only the first one', async () => {
    const config = getVaultConfig(root);
    writeWikiPage(join(config.wikiDir, 'a-first.md'), 'See [[Second Page]].', { title: 'First Page' });
    writeWikiPage(join(config.wikiDir, 'b-second.md'), 'The second page.', { title: 'Second Page' });

    const result = await handleObserve(config, { page: 'Second Page' }) as {
      found: boolean; page?: string; breakdown?: { hasLinksIn: boolean };
    };

    expect(result.found).toBe(true);
    expect(result.page).toBe('Second Page');
    expect(result.breakdown?.hasLinksIn).toBe(true);
    // A one-page look must not replace the vault-wide report of the day
    expect(existsSync(getObserverReportsDir(root))).toBe(false);

    const missing = await handleObserve(config, { page: 'No Such Page' }) as { found: boolean };
    expect(missing.found).toBe(false);
  });
});
