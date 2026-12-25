import { describe, it, expect } from 'vitest';
import { __internals } from '../src/mcp/http-server.js';

describe('MCP admin scope', () => {
  it('is given only by the exact admin scope', () => {
    expect(__internals.isScopeAuthorized('read:wiki not-admin', 'write:wiki')).toBe(false);
    expect(__internals.isScopeAuthorized('read:wiki not-admin', 'admin')).toBe(false);
    expect(__internals.isScopeAuthorized('read:wiki not-admin', 'read:wiki')).toBe(true);
    expect(__internals.isScopeAuthorized('read:wiki admin', 'write:wiki')).toBe(true);
    expect(__internals.isScopeAuthorized('admin', 'admin')).toBe(true);
  });
});
