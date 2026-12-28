import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

// Stand in for the CLI: an ingest that takes a moment
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  const spawn = () => {
    const proc = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setTimeout(() => proc.emit('close', 0), 100);
    return proc;
  };
  return { ...original, spawn, default: { ...original, spawn } };
});

import { startMcpServer } from '../src/mcp-server.js';

describe('stdio MCP server when stdin closes', () => {
  const realStdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;

  afterEach(() => {
    Object.defineProperty(process, 'stdin', realStdin);
    vi.restoreAllMocks();
  });

  it('answers a running request, and sends the whole answer, before it exits', async () => {
    const stdin = new PassThrough();
    Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
    const events: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown, sent?: unknown) => {
      if (String(chunk).includes('"id":7')) events.push('reply');
      if (typeof sent === 'function') setTimeout(() => { events.push('sent'); sent(); }, 20);
      return true;
    });
    vi.spyOn(process, 'exit').mockImplementation((() => { events.push('exit'); }) as never);

    await startMcpServer(process.cwd());
    stdin.end(`${JSON.stringify({
      jsonrpc: '2.0', id: 7, method: 'tools/call',
      params: { name: 'wikimem_ingest', arguments: { source: 'notes.md' } },
    })}\n`);

    await vi.waitFor(() => expect(events).toContain('exit'), { timeout: 3000 });
    expect(events).toEqual(['reply', 'sent', 'exit']);
  });

  it('refuses a line that holds only null, answers one with a line separator in its text, and goes on', async () => {
    const stdin = new PassThrough();
    Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
    let printed = '';
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      printed += String(chunk);
      return true;
    });
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    await startMcpServer(process.cwd());
    const method = ['one', 'two'].join(String.fromCharCode(0x2028, 0x2029));
    stdin.end(`null\n12\n[]\n${JSON.stringify({ jsonrpc: '2.0', id: 7, method })}\n{"jsonrpc":"2.0","id":8,"method":"tools/list"}`);

    await vi.waitFor(() => expect(printed).toContain('"id":8'), { timeout: 3000 });
    expect(printed.match(/"code":-32600/g)).toHaveLength(3);
    expect(printed.match(/"id":7/g)).toHaveLength(1);
  });
});
