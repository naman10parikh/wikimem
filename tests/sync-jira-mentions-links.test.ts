import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncJira } from '../src/core/sync/jira.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-jira-mentions-'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

describe('Jira description text', () => {
  it('keeps mentions, emoji, pasted links and linked text', async () => {
    const description = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Ask ' },
            { type: 'mention', attrs: { id: 'u1', text: '@Alice Smith' } },
            { type: 'text', text: ' ' },
            { type: 'emoji', attrs: { shortName: ':wave:' } },
            { type: 'text', text: ' about ' },
            { type: 'inlineCard', attrs: { url: 'https://example.com/plan' } },
            { type: 'text', text: ' and the ' },
            { type: 'text', text: 'runbook', marks: [{ type: 'link', attrs: { href: 'https://example.com/runbook' } }] },
          ],
        },
        { type: 'blockCard', attrs: { url: 'https://example.com/board' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'Next step' }] },
      ],
    };
    const issue = {
      key: 'ENG-1', id: '1', self: 'https://example.com',
      fields: {
        summary: 'Plan', status: { name: 'Open' }, issuetype: { name: 'Task' }, priority: null,
        assignee: null, reporter: null, labels: [], description, comment: { comments: [], total: 0 },
        created: '2026-01-01T00:00:00Z', updated: '2026-01-01T00:00:00Z',
        project: { key: 'ENG', name: 'Engineering' },
      },
    };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ issues: [issue] })));

    const result = await syncJira({ token: 't', vaultRoot: root, cloudId: 'c1' });

    expect(result.errors).toEqual([]);
    const raw = join(root, 'raw');
    const file = readdirSync(raw).flatMap((day) => readdirSync(join(raw, day)).map((f) => join(raw, day, f)))[0]!;
    expect(readFileSync(file, 'utf-8')).toContain(
      'Ask @Alice Smith :wave: about https://example.com/plan and the [runbook](https://example.com/runbook)\n'
      + 'https://example.com/board\nNext step\n',
    );
  });
});
