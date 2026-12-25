import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SyncScheduler } from '../src/core/sync/scheduler.js';

const FEED_URL = 'https://example.com/feed.xml';
const FEED = '<rss><channel><item><title>Post</title><link>https://example.com/post</link><description>Short</description></item></channel></rss>';

describe('SyncScheduler RSS connectors', () => {
  let vault: string;
  let scheduler: SyncScheduler;

  beforeEach(() => {
    vault = mkdtempSync(join(tmpdir(), 'wikimem-rss-schedule-'));
    writeFileSync(join(vault, '.wikimem-connectors.json'), JSON.stringify([
      { id: 'c1', type: 'rss', name: 'Feed', url: FEED_URL, syncSchedule: 'daily', status: 'idle' },
      { id: 'c2', type: 'rss', name: 'Manual feed', url: FEED_URL, status: 'idle' },
    ]));
    scheduler = new SyncScheduler(vault);
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => new Response(String(input) === FEED_URL ? FEED : '<p>Article</p>')));
  });

  afterEach(() => {
    scheduler.stopAll();
    vi.unstubAllGlobals();
    rmSync(vault, { recursive: true, force: true });
  });

  it('schedules a feed that has a schedule, with no OAuth token', () => {
    scheduler.startFromConfig();
    expect(scheduler.getSchedules()).toEqual([{ provider: 'rss:c1', pattern: '0 9 * * *' }]);
  });

  it('fetches the feed when the job runs', async () => {
    const results: Array<{ filesWritten: number; errors: string[] }> = [];
    scheduler.on('sync-complete', (r: { filesWritten: number; errors: string[] }) => results.push(r));
    await (scheduler as unknown as { runSync(provider: string): Promise<void> }).runSync('rss:c1');
    expect(results).toHaveLength(1);
    expect(results[0]!.errors).toEqual([]);
    expect(results[0]!.filesWritten).toBe(1);
  });
});
