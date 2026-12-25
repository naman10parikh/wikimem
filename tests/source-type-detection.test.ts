import { describe, it, expect } from 'vitest';
import { detectSourceType } from '../src/templates/source-types.js';

describe('detectSourceType', () => {
  it('does not read ordinary text with an email address as a tweet thread', () => {
    const text = 'The support team is an important part of the company. Contact ops@example.com for help.';
    expect(detectSourceType(text, 'support')).toBeNull();
  });

  it('counts an emoji that directly follows a word', () => {
    expect(detectSourceType('A thread🧵 on why small teams ship faster', 'saved')?.id).toBe('tweet-thread');
  });

  it('counts keywords in text written without spaces', () => {
    expect(detectSourceType('人気podcastの新しいepisodeです', 'saved')?.id).toBe('podcast');
  });

  it('still detects a real tweet thread', () => {
    const text = 'A thread 🧵\n\n1/ Here is why this matters. RT if you agree, @alice';
    expect(detectSourceType(text, 'saved')?.id).toBe('tweet-thread');
  });
});
