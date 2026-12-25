import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = vi.hoisted(() => ({ guilds: new Map<string, unknown>() }));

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

function channel(id: string, name: string, content: string): unknown {
  const message = {
    id: `m-${id}`,
    content,
    createdTimestamp: Date.parse('2026-12-01T00:00:00Z'),
    author: { username: 'ann', bot: false },
    attachments: new Map(),
  };
  return { id, name, type: 0, messages: { fetch: async () => new Map([[message.id, message]]) } };
}

describe('syncDiscord with channel names that look the same once stripped', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-discord-name-'));
    const channels = [
      channel('c1', '\u8cea\u554f', 'first body'),
      channel('c2', '\u96d1\u8ac7', 'second body'),
    ] as Array<{ id: string }>;
    state.guilds.clear();
    state.guilds.set('g1', {
      id: 'g1',
      name: 'Team',
      memberCount: 2,
      members: { me: null, cache: new Map() },
      roles: { cache: new Map() },
      client: { users: { cache: new Map() } },
      channels: { cache: new Map(channels.map((c) => [c.id, c])) },
    });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps every channel', async () => {
    const result = await syncDiscord({ botToken: 'test', vaultRoot: root });

    const raw = join(root, 'raw');
    const files = readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)).map((f) => join(raw, day, f)));
    const all = files.map((f) => readFileSync(f, 'utf-8')).join('\n');
    expect(result.errors).toEqual([]);
    expect(files).toHaveLength(result.filesWritten);
    expect(all).toContain('first body');
    expect(all).toContain('second body');
  });
});
