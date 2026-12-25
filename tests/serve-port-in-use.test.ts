import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createTcpServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer } from '../src/web/server.js';

let root: string;
let blocker: Server;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-port-'));
  mkdirSync(join(root, 'wiki'), { recursive: true });
  writeFileSync(join(root, 'AGENTS.md'), '# Schema\n', 'utf-8');
  blocker = createTcpServer();
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', () => resolve()));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => blocker.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
});

describe('createServer when the port is in use', () => {
  it('reports the failure and exits instead of saying it is running', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as unknown as typeof process.exit);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    createServer(root, (blocker.address() as AddressInfo).port);

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1), { timeout: 3000 });
    expect(error.mock.calls.flat().join('\n')).toContain('EADDRINUSE');
    expect(log.mock.calls.flat().join('\n')).not.toContain('web UI running');
  });
});
