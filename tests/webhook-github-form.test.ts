import { describe, it, expect } from 'vitest';
import { parseGitHubWebhook } from '../src/core/webhooks.js';

describe('parseGitHubWebhook with a form-encoded delivery', () => {
  it('reads a push from the payload field', () => {
    const push = {
      ref: 'refs/heads/main',
      repository: { full_name: 'acme/app' },
      commits: [{ id: 'abcdef1234', message: 'fix login', author: { name: 'Ada' } }],
    };
    const result = parseGitHubWebhook({ 'x-github-event': 'push' }, { payload: JSON.stringify(push) });
    expect(result?.title).toBe('Push to refs/heads/main in acme/app');
    expect(result?.content).toContain('fix login');
  });

  it('reads an issue from the payload field', () => {
    const issue = { action: 'opened', issue: { number: 7, title: 'Broken', body: 'It fails' } };
    const result = parseGitHubWebhook({ 'x-github-event': 'issues' }, { payload: JSON.stringify(issue) });
    expect(result?.event).toBe('issues.opened');
    expect(result?.content).toBe('It fails');
  });
});
