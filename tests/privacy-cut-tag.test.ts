import { describe, it, expect } from 'vitest';
import { decryptValue, encryptValue } from '../src/core/privacy.js';

describe('decryptValue', () => {
  it('opens its own value, and refuses one whose tag was cut to 4 bytes', () => {
    const sealed = encryptValue('hello');
    expect(decryptValue(sealed)).toBe('hello');
    const [iv, tag = '', text] = sealed.slice('enc:'.length).split(':');
    expect(decryptValue('enc:' + [iv, tag.slice(0, 8), text].join(':'))).toBeNull();
  });
});
