import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';

// Vitest gives every module a `require`, which hides this crash. So compile the two
// files as the build does and run them in plain Node, inside the repo so that
// "type": "module" and gray-matter both resolve.
const RUN = `import { join } from 'node:path';
import { runKarp007 } from './core/observer-patterns/karp-007-summary.js';
const root = process.argv[2];
const wiki = join(root, 'wiki');
await runKarp007(root, wiki, [join(wiki, 'acme.md')], new Map(), { providerFactory: async () => null });
`;

describe('KARP-007 in plain Node', () => {
  let dir: string;
  let vault: string;

  beforeEach(() => {
    dir = mkdtempSync(join(process.cwd(), '.test-karp007-'));
    for (const file of ['core/vault', 'core/observer-patterns/karp-007-summary']) {
      const out = join(dir, `${file}.js`);
      mkdirSync(dirname(out), { recursive: true });
      const { outputText } = ts.transpileModule(readFileSync(join('src', `${file}.ts`), 'utf-8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, esModuleInterop: true },
      });
      writeFileSync(out, outputText, 'utf-8');
    }
    writeFileSync(join(dir, 'run.mjs'), RUN, 'utf-8');
    vault = join(dir, 'vault');
    mkdirSync(join(vault, 'wiki'), { recursive: true });
    writeFileSync(join(vault, 'wiki', 'acme.md'), '---\ntitle: Acme\n---\n\nAcme makes anvils.\n', 'utf-8');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (): void => {
    execFileSync(process.execPath, [join(dir, 'run.mjs'), vault], { stdio: 'pipe' });
  };

  it('writes INDEX.md and the cache', () => {
    run();
    expect(readFileSync(join(vault, 'wiki', 'INDEX.md'), 'utf-8')).toContain('# Wiki INDEX');
    expect(existsSync(join(vault, '.wikimem', 'wiki-summary-cache.json'))).toBe(true);
  });

  it('never writes over the catalog index.md', () => {
    const catalog = join(vault, 'wiki', 'index.md');
    writeFileSync(catalog, '# My catalog\n', 'utf-8');
    run();
    expect(readFileSync(catalog, 'utf-8')).toBe('# My catalog\n');
  });
});
