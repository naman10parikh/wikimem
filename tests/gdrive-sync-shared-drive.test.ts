import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncGDrive } from '../src/core/sync/gdrive.js';

describe('syncGDrive with a folder in a shared drive', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-gdrive-shared-'));
    // Like Drive: shared drive items appear only when the request asks for them
    vi.stubGlobal('fetch', async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      const supported = searchParams.get('supportsAllDrives') === 'true';
      if (pathname.endsWith('/files/d1')) {
        return supported ? new Response('shared body') : new Response('File not found', { status: 404 });
      }
      const included = supported && searchParams.get('includeItemsFromAllDrives') === 'true';
      const file = { id: 'd1', name: 'Plan.txt', mimeType: 'text/plain', modifiedTime: '2026-12-01T00:00:00Z' };
      return new Response(JSON.stringify({ files: included ? [file] : [] }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the files in that folder', async () => {
    const result = await syncGDrive({ token: 'test', vaultRoot: root, filters: { folderId: 'shared-folder' } });

    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(1);
    const dir = join(root, 'wiki', 'sources');
    expect(readFileSync(join(dir, readdirSync(dir)[0]!), 'utf-8')).toContain('shared body');
  });
});
