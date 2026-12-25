import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('build script', () => {
  it('fails when any step fails, so CI catches TypeScript errors', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8')) as {
      scripts: { build: string };
    };
    const steps = pkg.scripts.build.split('&&').map((s) => s.trim());

    expect(steps[0]).toBe('tsc');
    // "||", ";" and "2>/dev/null" each hide a failed step
    expect(pkg.scripts.build).not.toMatch(/\|\||;|\/dev\/null/);
  });
});
