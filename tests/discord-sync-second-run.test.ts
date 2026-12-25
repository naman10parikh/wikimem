import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = vi.hoisted(() => ({
  guilds: new Map<string, unknown>(),
  messages: [] as Array<{ id: string }>,
}));

vi.mock('discord.js', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeClient extends EventEmitter {
    guilds = { cache: state.guilds };
    private ready = false;
    async login(): Promise<void> {
      setTimeout(() => {
        this.ready = true;
        this.emit('ready');
      }, 0);
    }
    isReady(): boolean {
      return this.ready;
    }
    async destroy(): Promise<void> {}
  }
  return {
    Client: FakeClient,
    GatewayIntentBits: { Guilds: 1, GuildMessages: 512, MessageContent: 32768 },
    ChannelType: { GuildText: 0, GuildAnnouncement: 5 },
  };
});

import { syncDiscord } from '../src/core/sync/discord.js';

function message(id: string, iso: string, content: string): { id: string } {
  return {
    id,
    content,
    createdTimestamp: Date.parse(iso),
    author: { username: 'ann', bot: false },
    attachments: new Map(),
  } as { id: string };
}

describe('a second syncDiscord run on the same day', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-discord-rerun-'));
    vi.useFakeTimers({ now: new Date('2026-12-20T15:00:00Z'), toFake: ['Date'] });
    const channel = {
      id: 'c1',
      name: 'general',
      type: 0,
      messages: { fetch: async () => new Map(state.messages.map((m) => [m.id, m])) },
    };
    state.guilds.clear();
    state.guilds.set('g1', {
      id: 'g1',
      name: 'Team',
      memberCount: 2,
      members: { me: null, cache: new Map() },
      roles: { cache: new Map() },
      client: { users: { cache: new Map() } },
      channels: { cache: new Map([[channel.id, channel]]) },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the older messages the first run saved, once each', async () => {
    const morning = message('m1', '2026-12-20T06:00:00Z', 'morning note');
    const afternoon = message('m2', '2026-12-20T14:00:00Z', 'afternoon note');

    state.messages = [morning];
    await syncDiscord({ botToken: 'test', vaultRoot: root });

    // Discord returns the newest message first
    state.messages = [afternoon, morning];
    const filters = { since: '2026-12-20T12:00:00Z' };
    await syncDiscord({ botToken: 'test', vaultRoot: root, filters });
    await syncDiscord({ botToken: 'test', vaultRoot: root, filters });

    const dir = join(root, 'raw', '2026-12-20');
    const file = readdirSync(dir).find((f) => f.includes('general'))!;
    const text = readFileSync(join(dir, file), 'utf-8');
    expect(text.split('morning note')).toHaveLength(2);
    expect(text.split('afternoon note')).toHaveLength(2);
    expect(text.indexOf('morning note')).toBeLessThan(text.indexOf('afternoon note'));
    expect(text).toContain('message_count: 2');
  });
});
