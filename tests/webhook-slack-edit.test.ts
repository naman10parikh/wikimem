import { describe, it, expect } from 'vitest';
import { parseSlackWebhook } from '../src/core/webhooks.js';

describe('parseSlackWebhook with an edited message', () => {
  it('keeps the new text and its author', () => {
    const result = parseSlackWebhook({}, {
      type: 'event_callback',
      team_id: 'T1',
      event: {
        type: 'message',
        subtype: 'message_changed',
        channel: 'C1',
        ts: '2.0',
        message: { type: 'message', user: 'U1', text: 'The launch is on Friday', ts: '1.0' },
        previous_message: { type: 'message', user: 'U1', text: 'The launch is on Monday', ts: '1.0' },
      },
    });
    expect(result?.content).toBe('The launch is on Friday');
    expect(result?.metadata['user']).toBe('U1');
  });
});
