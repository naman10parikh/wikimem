import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolve } from 'node:path';

const { startMcpServer } = vi.hoisted(() => ({ startMcpServer: vi.fn() }));
vi.mock('../src/mcp-server.js', () => ({ startMcpServer }));

describe('wikimem-mcp --vault', () => {
  const argv = process.argv;

  beforeEach(() => {
    vi.resetModules();
    startMcpServer.mockClear();
  });

  afterEach(() => {
    process.argv = argv;
  });

  it.each([
    [['--vault', '/tmp/other-vault']],
    [['--vault=/tmp/other-vault']],
  ])('serves the named vault for %j', async (args) => {
    process.argv = ['node', 'mcp-entry.js', ...args];
    await import('../src/mcp-entry.js');
    expect(startMcpServer).toHaveBeenCalledWith(resolve('/tmp/other-vault'));
  });
});
