import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Command } from 'commander';
import { registerInitCommand } from '../src/cli/commands/init.js';

vi.mock('../src/core/ingest.js', () => ({
  ingestSource: vi.fn(async () => ({ title: 't', pagesUpdated: 1, linksAdded: 0, rawPath: '' })),
}));
vi.mock('../src/providers/index.js', () => ({ createProviderFromUserConfig: () => ({}) }));

const FAKE_TOKEN = 'not-a-real-token';

describe('init --from-repo --keep-clone', () => {
  let base: string;
  let repo: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'wikimem-init-token-'));
    repo = join(base, 'repo');
    mkdirSync(repo);
    writeFileSync(join(repo, 'README.md'), '# Widget');
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['add', '.'], { cwd: repo });
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init'],
      { cwd: repo },
    );

    // No network: git reads the local repository in place of the GitHub URL
    vi.stubEnv('GITHUB_TOKEN', FAKE_TOKEN);
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.${pathToFileURL(repo).href}.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', `https://x-access-token:${FAKE_TOKEN}@github.com/acme/widget.git`);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(base, { recursive: true, force: true });
  });

  it('does not leave the GitHub token in the kept clone', async () => {
    const vault = join(base, 'vault');
    const program = new Command();
    registerInitCommand(program);
    await program.parseAsync(
      ['init', vault, '--from-repo', 'https://github.com/acme/widget.git', '--keep-clone'],
      { from: 'user' },
    );

    const gitConfig = readFileSync(join(vault, '.wikimem-clone-tmp', '.git', 'config'), 'utf-8');
    expect(gitConfig).toContain('https://github.com/acme/widget.git');
    expect(gitConfig).not.toContain(FAKE_TOKEN);
  });
});
