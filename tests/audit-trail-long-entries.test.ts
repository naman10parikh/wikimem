import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendAuditEntry, readAuditTrail } from '../src/core/audit-trail.js';

function appendRun(root: string, summary: string, pageCount: number): void {
  appendAuditEntry(root, {
    action: 'observe',
    actor: 'observer',
    summary,
    pagesAffected: Array.from({ length: pageCount }, (_, i) => `a-page-with-a-normal-slug-${i}`),
  });
}

describe('readAuditTrail with long entries', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-audit-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('returns the full limit, newest first', () => {
    for (let i = 0; i < 60; i++) appendRun(root, `run ${i}`, 100);
    const entries = readAuditTrail(root, 50);
    expect(entries).toHaveLength(50);
    expect(entries[0]?.summary).toBe('run 59');
    expect(entries[49]?.summary).toBe('run 10');
  });

  it('does not return an empty list when one entry is larger than the tail window', () => {
    appendRun(root, 'big run', 3000);
    expect(readAuditTrail(root, 50).map((e) => e.summary)).toEqual(['big run']);
  });
});
