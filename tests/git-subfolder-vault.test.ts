import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { getGraphAtCommit, getTreeAtCommit } from '../src/core/git.js';

describe('a past commit of a vault', () => {
  let dir: string;
  let repo: string;

  beforeEach(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'wikimem-subfolder-')));
    repo = join(dir, 'repo');
    for (const vault of [repo, join(repo, 'notes')]) {
      mkdirSync(join(vault, 'wiki', 'concepts'), { recursive: true });
      writeFileSync(join(vault, 'wiki', 'index.md'), '---\ntitle: Index\n---\n\n[[RAG]]\n');
      writeFileSync(join(vault, 'wiki', 'concepts', 'rag.md'), '---\ntitle: RAG\n---\n\nText\n');
    }
    const git = simpleGit(repo);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.com');
    await git.addConfig('commit.gpgsign', 'false');
    await git.add('.');
    await git.commit('first');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  async function expectGraph(vault: string): Promise<void> {
    const graph = await getGraphAtCommit(vault, 'HEAD');
    expect(graph.nodes.map((n) => `${n.category}/${n.id}`).sort()).toEqual(['concepts/rag', 'page/index']);
    expect(graph.links).toEqual([{ source: 'index', target: 'rag' }]);
  }

  it('lists the files and graph when the vault is a folder in the repository', async () => {
    const vault = join(repo, 'notes');
    expect(await getTreeAtCommit(vault, 'HEAD')).toEqual(['wiki/concepts/rag.md', 'wiki/index.md']);
    expect(await getTreeAtCommit(vault, 'HEAD', 'wiki/concepts')).toEqual(['wiki/concepts/rag.md']);
    await expectGraph(vault);
  });

  it('lists them when the vault is opened through a symlink', async () => {
    const link = join(dir, 'link');
    symlinkSync(repo, link);
    expect(await getTreeAtCommit(link, 'HEAD', 'wiki')).toEqual(['wiki/concepts/rag.md', 'wiki/index.md']);
    await expectGraph(link);
  });

  it('still lists the whole repository when the vault is its root', async () => {
    expect(await getTreeAtCommit(repo, 'HEAD')).toEqual([
      'notes/wiki/concepts/rag.md',
      'notes/wiki/index.md',
      'wiki/concepts/rag.md',
      'wiki/index.md',
    ]);
    await expectGraph(repo);
  });
});
