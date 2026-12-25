import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishWiki } from '../src/core/publish.js';

describe('publishWiki dates', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-publish-dates-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function publishFeed(): Array<{ title: string; date_modified: string }> {
    const outDir = join(root, '_site');
    publishWiki(root, {
      outDir,
      baseUrl: 'https://example.com',
      title: 'Test',
      description: 'Test',
      author: 'Test',
      format: ['html', 'rss', 'json-feed', 'digest'],
    });
    return JSON.parse(readFileSync(join(outDir, 'feed.json'), 'utf-8')).items;
  }

  it('publishes pages with unquoted YAML dates, newest first', () => {
    writeFileSync(join(root, 'wiki', 'a.md'), '---\ntitle: Older\nupdated: 2026-04-01\n---\n\nOne.\n', 'utf-8');
    writeFileSync(join(root, 'wiki', 'b.md'), '---\ntitle: Newer\nupdated: 2026-04-02\n---\n\nTwo.\n', 'utf-8');

    const items = publishFeed();
    expect(items.map((i) => i.title)).toEqual(['Newer', 'Older']);
    expect(items[0]!.date_modified).toBe('2026-04-02T00:00:00.000Z');
  });

  it('falls back to the file time when the date is not a date', () => {
    writeFileSync(join(root, 'wiki', 'a.md'), '---\ntitle: Vague\nupdated: last week\n---\n\nOne.\n', 'utf-8');

    const items = publishFeed();
    expect(items).toHaveLength(1);
    expect(Number.isNaN(Date.parse(items[0]!.date_modified))).toBe(false);
  });
});
