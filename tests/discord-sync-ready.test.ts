import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = vi.hoisted(() => ({ becomesReady: true, destroyed: 0 }));

vi.mock('discord.js', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeClient extends EventEmitter {
    guilds = { cache: new Map() };
    private ready = false;
    // With no servers to wait for, discord.js emits ready before login() resolves
    async login(): Promise<void> {
      if (!state.becomesReady) return;
      this.ready = true;
      this.emit('ready');
    }
    isReady(): boolean {
      return this.ready;
    }
    async destroy(): Promise<void> {
      state.destroyed++;
    }
  }
  return {
    Client: FakeClient,
    GatewayIntentBits: { Guilds: 1, GuildMessages: 512, MessageContent: 32768 },
    ChannelType: { GuildText: 0, GuildAnnouncement: 5 },
  };
});

import { syncDiscord } from '../src/core/sync/discord.js';

describe('waiting for the Discord client to be ready', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-discord-ready-'));
    state.becomesReady = true;
    state.destroyed = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it('works for a bot that is in no servers yet', async () => {
    const result = await syncDiscord({ botToken: 'test', vaultRoot: root });
    expect(result.errors).toEqual([]);
    expect(result.filesWritten).toBe(0);
  });

  it('closes a client that never becomes ready', async () => {
    state.becomesReady = false;
    vi.useFakeTimers();
    const failed = expect(syncDiscord({ botToken: 'test', vaultRoot: root })).rejects.toThrow('ready within 15s');
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
    expect(state.destroyed).toBe(1);
  });
});
