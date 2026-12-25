import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Handler = (req: unknown, res: unknown) => unknown;
const routes = vi.hoisted(() => new Map<string, Handler>());

// Keep the route handlers instead of opening a port
vi.mock('express', () => {
  const record = (method: string) => (path: string, handler: Handler) => {
    routes.set(`${method} ${path}`, handler);
  };
  const app = {
    use: () => undefined,
    options: () => undefined,
    listen: () => undefined,
    get: record('GET'),
    post: record('POST'),
    put: record('PUT'),
    patch: record('PATCH'),
    delete: record('DELETE'),
  };
  const middleware = () => undefined;
  return { default: Object.assign(() => app, { json: middleware, urlencoded: middleware, static: middleware }) };
});

// Background work that createServer starts, none of it needed by the page routes
vi.mock('../src/mcp/http-server.js', () => ({ registerMcpHttpRoutes: () => undefined }));
vi.mock('../src/core/scheduler.js', () => ({ getAutomationScheduler: () => ({}), isValidAutomationId: () => false }));
vi.mock('../src/core/sync/index.js', () => ({
  SyncScheduler: class {
    startFromConfig(): void {}
    on(): void {}
  },
}));
vi.mock('../src/core/connectors.js', () => ({
  getConnectorManager: () => ({ on: () => undefined, startAllWatchers: () => undefined }),
}));
vi.mock('../src/core/ingest.js', () => ({ ingestSource: async () => undefined }));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => undefined }));
vi.mock('../src/core/git.js', () => ({ autoCommit: async () => null, isGitRepo: async () => false }));

import { createServer } from '../src/web/server.js';

const AI_PAGE = '---\ntitle: AI\ntype: concepts\n---\n\nThe page about AI.\n';

async function call(route: string, title: string, body: unknown = {}): Promise<{ status: number; body: unknown }> {
  const handler = routes.get(route);
  if (!handler) throw new Error(`No such route: ${route}`);
  const reply = { status: 200, body: undefined as unknown };
  const res = {
    status(code: number) {
      reply.status = code;
      return res;
    },
    json(value: unknown) {
      reply.body = value;
      return res;
    },
  };
  await handler({ params: { title }, query: {}, body }, res);
  return reply;
}

describe('page routes with non-Latin titles', () => {
  let root: string;
  let wikiDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-non-latin-'));
    wikiDir = join(root, 'wiki');
    mkdirSync(wikiDir);
    writeFileSync(join(wikiDir, 'ai.md'), AI_PAGE, 'utf-8');
    routes.clear();
    createServer(root, 0);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['GET /api/pages/:title', {}],
    ['GET /api/pages/:title/raw', {}],
    ['GET /api/pages/:title/excerpt', {}],
    ['PUT /api/pages/:title', { content: 'Replaced' }],
    ['DELETE /api/pages/:title', {}],
    ['PATCH /api/pages/:title/validate', { validation_status: 'wrong' }],
    ['POST /api/pages/:title/rename', { newTitle: 'Renamed' }],
    ['POST /api/pages/:title/move', { targetCategory: 'entities' }],
  ])('%s does not take the page "AI" for "量子 AI"', async (route, body) => {
    const reply = await call(route, '量子 AI', body);

    expect(reply.status).toBe(404);
    expect(existsSync(join(wikiDir, 'ai.md'))).toBe(true);
    expect(readFileSync(join(wikiDir, 'ai.md'), 'utf-8')).toBe(AI_PAGE);
  });

  it('renames a page to a non-Latin title', async () => {
    const reply = await call('POST /api/pages/:title/rename', 'AI', { newTitle: '机器学习' });

    expect(reply.body).toEqual({ status: 'renamed', newTitle: '机器学习', newSlug: '机器学习' });
    expect(existsSync(join(wikiDir, '机器学习.md'))).toBe(true);
    expect(existsSync(join(wikiDir, 'ai.md'))).toBe(false);
  });
});
