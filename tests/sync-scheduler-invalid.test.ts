import { afterEach, describe, expect, it } from 'vitest';
import { SyncScheduler } from '../src/core/sync/scheduler.js';

describe('SyncScheduler.schedule with an invalid pattern', () => {
  const scheduler = new SyncScheduler('/nonexistent-vault');

  afterEach(() => scheduler.stopAll());

  it('keeps the working schedule and reports the failure', () => {
    expect(scheduler.schedule('notion', 'every-6h')).toBe(true);
    expect(scheduler.schedule('notion', 'every-12h')).toBe(false);
    expect(scheduler.getSchedules()).toEqual([{ provider: 'notion', pattern: '0 */6 * * *' }]);
  });

  it('still replaces the schedule when the new one is valid', () => {
    scheduler.schedule('notion', 'every-6h');
    expect(scheduler.schedule('notion', 'daily')).toBe(true);
    expect(scheduler.getSchedules()).toEqual([{ provider: 'notion', pattern: '0 9 * * *' }]);
  });
});
