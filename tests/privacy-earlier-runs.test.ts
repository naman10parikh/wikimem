/** "Delete all data" also counts for what the running server remembers. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Server, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { pipelineEvents } from '../src/core/pipeline-events.js';
import { createServer } from '../src/web/server.js';

const root = mkdtempSync(join(tmpdir(), 'wikimem-earlier-runs-'));
let server: Server;

beforeAll(async () => {
  for (const folder of ['wiki', 'raw', '.wikimem']) mkdirSync(join(root, folder));
  const off = { enabled: false };
  writeFileSync(join(root, '.wikimem', 'scheduler-state.json'), JSON.stringify(
    { automations: { 'connector-sync': off, 'pipeline-watcher': off, observer: off } }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const listen = vi.spyOn(Server.prototype, 'listen');
  createServer(root, 0); // 0 picks a free port
  server = listen.mock.contexts[0] as Server;
  await vi.waitFor(() => expect(server.address()).toBeTruthy(), { timeout: 10_000 });
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function ingest(source: string): void {
  pipelineEvents.startRun(source);
  pipelineEvents.completeRun({ pagesCreated: 1, linksAdded: 0, title: `About ${source}` });
}

it('"delete all data" makes a running server forget the names of earlier runs', async () => {
  const saved = join(root, '.wikimem', 'pipeline-runs.json');
  await vi.waitFor(() => { ingest('divorce.pdf'); expect(existsSync(saved)).toBe(true); });
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/privacy/data`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json', Connection: 'close' }, body: '{"confirm":"DELETE ALL DATA"}' });
  expect(res.status).toBe(200);
  expect(existsSync(saved)).toBe(false);

  ingest('recipe.md');
  expect(pipelineEvents.getRecentRuns().map((run) => run.source)).toEqual(['recipe.md']);
  expect(readFileSync(saved, 'utf-8')).not.toContain('divorce');
});
