import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditBaseUrl, auditExitCode } from '../scripts/vibe-audit-result.mjs';

describe('vibe-audit', () => {
  it('exits 1 when a surface failed or logged a console error', () => {
    expect(auditExitCode({ surfacesFailed: 0, surfacesWithErrors: 0 })).toBe(0);
    expect(auditExitCode({ surfacesFailed: 1, surfacesWithErrors: 0 })).toBe(1);
    expect(auditExitCode({ surfacesFailed: 0, surfacesWithErrors: 1 })).toBe(1);
  });

  it('uses port 3456 unless WIKIMEM_AUDIT_PORT is set', () => {
    expect(auditBaseUrl({})).toBe('http://localhost:3456');
    expect(auditBaseUrl({ WIKIMEM_AUDIT_PORT: '4000' })).toBe('http://localhost:4000');
  });

  it('the script uses both', () => {
    const script = readFileSync(join(process.cwd(), 'scripts', 'vibe-audit.mjs'), 'utf-8');
    expect(script).toContain('const BASE = auditBaseUrl(process.env);');
    expect(script).toContain('process.exitCode = auditExitCode(summary);');
  });
});
