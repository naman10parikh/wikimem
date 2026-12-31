import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { simpleGit, type SimpleGit, type StatusResult } from 'simple-git';
import type { VaultConfig } from './vault.js';
import { listWikiPages, wikilinkTarget } from './vault.js';
import { ensureVaultGitignore, SECRET_FILES } from './privacy.js';

export interface GitConfig {
  enabled: boolean;
  autoCommit: boolean;
  remote?: string;
  defaultBranch: string;
}

export interface GitCommitResult {
  hash: string;
  branch: string;
  message: string;
  filesChanged: number;
}

export interface GitLogEntry {
  hash: string;
  hashShort: string;
  author: string;
  date: string;
  message: string;
  filesChanged: string[];
  isWiki: boolean;
}

export interface GitBranchInfo {
  current: string;
  all: string[];
  isDetached: boolean;
}

export interface GitDiffEntry {
  file: string;
  insertions: number;
  deletions: number;
  binary: boolean;
}

export const WIKI_COMMIT_PREFIX = 'wiki:';

/**
 * simple-git 4 keeps the user's GIT_* settings from git. Pass them on, since they may say who commits and how a push
 * signs in, except those that point git at another repository: a git hook sets them.
 */
function getGit(vaultRoot: string): SimpleGit {
  const allowEnvironment = Object.keys(process.env).filter((name) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR)$/.test(name));
  return simpleGit(vaultRoot, { allowEnvironment });
}

export function isWikiCommit(message: string): boolean {
  return message.startsWith(WIKI_COMMIT_PREFIX);
}

export async function isGitRepo(vaultRoot: string): Promise<boolean> {
  try {
    const git = getGit(vaultRoot);
    await git.status();
    return true;
  } catch {
    return false;
  }
}

/** The secret files that git already tracks: .gitignore does not hold back a tracked file. */
export async function trackedSecrets(vaultRoot: string): Promise<string[]> {
  if (!(await isGitRepo(vaultRoot))) return [];
  return (await getGit(vaultRoot).raw(['ls-files', '--', ...SECRET_FILES])).split('\n').filter(Boolean);
}

/** The whole vault, less those files: each commit would take in their newest keys. */
async function vaultPaths(vaultRoot: string): Promise<string[]> {
  return ['.', ...(await trackedSecrets(vaultRoot)).map((file) => `:(exclude)${file}`)];
}

export async function initGitRepo(config: VaultConfig): Promise<{ initialized: boolean; message: string }> {
  const git = getGit(config.root);

  if (await isGitRepo(config.root)) {
    return { initialized: false, message: 'Already a git repository' };
  }

  await git.init();

  const gitignorePath = join(config.root, '.gitignore');
  if (!existsSync(gitignorePath)) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(gitignorePath, [
      'node_modules/',
      '.env',
      '.wikimem/history/snapshots/',
      '.DS_Store',
      '*.log',
    ].join('\n') + '\n', 'utf-8');
  }

  ensureVaultGitignore(config.root);
  await git.add('.');
  await git.commit('wiki: feat: initialize wikimem vault');

  return { initialized: true, message: 'Initialized git repository with initial commit' };
}

export async function autoCommit(
  vaultRoot: string,
  automation: 'ingest' | 'scrape' | 'improve' | 'manual' | 'restore' | 'observe' | 'resolve',
  summary: string,
  details?: string,
): Promise<GitCommitResult | null> {
  if (!(await isGitRepo(vaultRoot))) return null;

  // The vault may be a folder in a larger repository: '.' keeps the user's other work out of this commit
  const git = getGit(vaultRoot);
  const paths = await vaultPaths(vaultRoot);
  if ((await git.status(paths)).files.length === 0) return null;

  // 'add .' takes in all that is not ignored, and a folder that `init` did not make may ignore nothing: keep sources and keys out
  ensureVaultGitignore(vaultRoot);
  const status = await git.status(paths);
  await git.add(paths);

  const prefix = automation === 'manual' ? 'feat(manual)' :
    automation === 'restore' ? 'revert(restore)' :
    automation === 'improve' ? 'refactor(improve)' :
    `feat(${automation})`;

  const message = `wiki: ${prefix}: ${summary}`;
  const body = details ? `\n\n${details}` : '';
  const fullMessage = message + body;

  const result = await git.commit(fullMessage, paths);
  const branch = (await git.branch()).current;

  return {
    hash: result.commit || 'unknown',
    branch,
    message,
    filesChanged: status.files.length,
  };
}

export async function getGitLog(
  vaultRoot: string,
  limit: number = 50,
  options?: { wikiOnly?: boolean; search?: string },
): Promise<GitLogEntry[]> {
  if (!(await isGitRepo(vaultRoot))) return [];

  const git = getGit(vaultRoot);
  const fetchLimit = options?.wikiOnly ? limit * 3 : limit;
  const logOpts: Record<string, unknown> = { maxCount: fetchLimit, '--stat': null };

  if (options?.search) {
    logOpts['--grep'] = options.search;
  }

  const log = await git.log(logOpts);

  let entries = log.all.map((entry) => ({
    hash: entry.hash,
    hashShort: entry.hash.substring(0, 7),
    author: entry.author_name,
    date: entry.date,
    message: entry.message,
    filesChanged: entry.diff?.files?.map(f => f.file) ?? [],
    isWiki: isWikiCommit(entry.message),
  }));

  if (options?.wikiOnly) {
    entries = entries.filter((e) => e.isWiki);
  }

  return entries.slice(0, limit);
}

// Git's own ID for a tree with no files
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** What a commit is compared with: its parent, or the empty tree for the first commit, which has no parent. */
async function diffBase(git: SimpleGit, commitHash: string): Promise<string> {
  // Git reads a leading dash as an option, and --output=<file> would overwrite that file
  if (commitHash.startsWith('-')) throw new Error(`Invalid commit: ${commitHash}`);
  try {
    await git.raw(['rev-parse', '--verify', `${commitHash}~1`]);
    return `${commitHash}~1`;
  } catch {
    return EMPTY_TREE;
  }
}

export async function getGitDiff(
  vaultRoot: string,
  commitHash: string,
): Promise<{ diff: string; stats: GitDiffEntry[] }> {
  if (!(await isGitRepo(vaultRoot))) return { diff: '', stats: [] };

  const git = getGit(vaultRoot);

  const base = await diffBase(git, commitHash);
  const diff = await git.diff([base, commitHash]);
  const diffStat = await git.diffSummary([base, commitHash]);

  return {
    diff,
    stats: diffStat.files.map((f) => ({
      file: f.file,
      insertions: 'insertions' in f ? f.insertions : 0,
      deletions: 'deletions' in f ? f.deletions : 0,
      binary: f.binary,
    })),
  };
}

export async function getBranches(vaultRoot: string): Promise<GitBranchInfo> {
  if (!(await isGitRepo(vaultRoot))) {
    return { current: 'main', all: [], isDetached: false };
  }

  const git = getGit(vaultRoot);
  const branches = await git.branch();

  return {
    current: branches.current,
    all: branches.all,
    isDetached: branches.detached,
  };
}

export async function createBranch(
  vaultRoot: string,
  branchName: string,
  fromHash?: string,
): Promise<{ created: boolean; message: string }> {
  if (!(await isGitRepo(vaultRoot))) {
    return { created: false, message: 'Not a git repository' };
  }

  const git = getGit(vaultRoot);

  try {
    // Git reads a leading dash as an option, and -D would delete the branch named next to it
    if (branchName.startsWith('-') || fromHash?.startsWith('-')) throw new Error(`Invalid branch name or commit: ${branchName}`);
    if (fromHash) {
      await git.raw(['branch', branchName, fromHash]);
      return { created: true, message: `Created branch ${branchName} from ${fromHash.substring(0, 7)}` };
    }
    await git.checkoutLocalBranch(branchName);
    return { created: true, message: `Created and switched to branch: ${branchName}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { created: false, message: `Failed to create branch: ${msg}` };
  }
}

export async function switchBranch(
  vaultRoot: string,
  branchName: string,
): Promise<{ switched: boolean; message: string }> {
  if (!(await isGitRepo(vaultRoot))) {
    return { switched: false, message: 'Not a git repository' };
  }

  const git = getGit(vaultRoot);

  try {
    // Git reads a leading dash as an option, and -f would discard every uncommitted edit
    if (branchName.startsWith('-')) throw new Error(`Invalid branch name: ${branchName}`);
    // Without the --, git takes a name that is no branch as a path and discards the edits in it
    await git.checkout([branchName, '--']);
    return { switched: true, message: `Switched to branch: ${branchName}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { switched: false, message: `Failed to switch branch: ${msg}` };
  }
}

export async function getGitStatus(vaultRoot: string): Promise<StatusResult | null> {
  if (!(await isGitRepo(vaultRoot))) return null;

  const git = getGit(vaultRoot);
  return git.status();
}

export async function createTag(
  vaultRoot: string,
  tagName: string,
  message?: string,
  wikiNamespace: boolean = true,
): Promise<{ created: boolean; message: string; tag: string }> {
  if (!(await isGitRepo(vaultRoot))) {
    return { created: false, message: 'Not a git repository', tag: '' };
  }

  const git = getGit(vaultRoot);
  const prefixed = wikiNamespace && !tagName.startsWith('wiki/') ? `wiki/${tagName}` : tagName;

  try {
    if (message) {
      await git.tag(['-a', prefixed, '-m', message]);
    } else {
      await git.tag([prefixed]);
    }
    return { created: true, message: `Created tag: ${prefixed}`, tag: prefixed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { created: false, message: `Failed to create tag: ${msg}`, tag: '' };
  }
}

export async function restoreToCommit(
  vaultRoot: string,
  commitHash: string,
): Promise<{ restored: boolean; branch: string; message: string }> {
  if (!(await isGitRepo(vaultRoot))) {
    return { restored: false, branch: '', message: 'Not a git repository' };
  }

  const git = getGit(vaultRoot);
  const branchName = `wiki/restore-${commitHash.substring(0, 7)}`;

  try {
    // Git reads a leading dash as an option, and -f would discard every uncommitted edit
    if (commitHash.startsWith('-')) throw new Error(`Invalid commit: ${commitHash}`);
    await git.checkout(['-b', branchName, commitHash]);
    return {
      restored: true,
      branch: branchName,
      message: `Restored to commit ${commitHash.substring(0, 7)} on new branch: ${branchName}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { restored: false, branch: '', message: `Failed to restore: ${msg}` };
  }
}

export async function getFileAtCommit(
  vaultRoot: string,
  commitHash: string,
  filePath: string,
): Promise<string | null> {
  if (!(await isGitRepo(vaultRoot))) return null;

  const git = getGit(vaultRoot);
  try {
    return await git.show([`${commitHash}:${filePath}`]);
  } catch {
    return null;
  }
}

export async function getTreeAtCommit(
  vaultRoot: string,
  commitHash: string,
  path: string = '',
): Promise<string[]> {
  if (!(await isGitRepo(vaultRoot))) return [];

  const git = getGit(vaultRoot);
  try {
    // Git runs in the vault, and ls-tree takes and returns paths relative to the folder it runs in
    const result = await git.raw(['ls-tree', '-r', '--name-only', commitHash, ...(path ? ['--', path] : [])]);
    return result.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

export interface GraphNodeSnapshot {
  id: string;
  title: string;
  category: string;
  linksIn: number;
}

export interface GraphSnapshot {
  nodes: GraphNodeSnapshot[];
  links: Array<{ source: string; target: string }>;
}

export interface ParsedDiffFile {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  insertions: number;
  deletions: number;
  hunks: Array<{
    header: string;
    lines: Array<{ type: 'add' | 'del' | 'ctx'; content: string }>;
  }>;
}

export interface ParsedDiff {
  files: ParsedDiffFile[];
  stats: { additions: number; deletions: number; filesChanged: number };
}

export interface PushResult {
  pushed: boolean;
  remote: string;
  branch: string;
  message: string;
}

export interface PRSubmission {
  branch: string;
  baseBranch: string;
  pushed: boolean;
  pushMessage: string;
  diff: {
    filesAdded: string[];
    filesModified: string[];
    filesDeleted: string[];
    totalAdditions: number;
    totalDeletions: number;
  };
}

export function parseDiffOutput(rawDiff: string): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [];
  const fileSections = rawDiff.split(/^diff --git /m).filter(Boolean);

  for (const section of fileSections) {
    const headerMatch = section.match(/^a\/(.+?) b\/(.+)/);
    if (!headerMatch) continue;

    const aPath = headerMatch[1]!;
    const bPath = headerMatch[2]!;

    let status: ParsedDiffFile['status'] = 'modified';
    if (section.includes('new file mode')) status = 'added';
    else if (section.includes('deleted file mode')) status = 'deleted';
    else if (section.includes('rename from')) status = 'renamed';

    const hunks: ParsedDiffFile['hunks'] = [];
    const hunkRegex = /^@@\s+[^@]+@@.*$/gm;
    let match;
    const hunkHeaders: Array<{ header: string; index: number }> = [];

    while ((match = hunkRegex.exec(section)) !== null) {
      hunkHeaders.push({ header: match[0], index: match.index + match[0].length });
    }

    let insertions = 0;
    let deletions = 0;

    for (let i = 0; i < hunkHeaders.length; i++) {
      const start = hunkHeaders[i]!.index;
      const end = i + 1 < hunkHeaders.length ? section.lastIndexOf('\n@@', hunkHeaders[i + 1]!.index) : section.length;
      const body = section.substring(start, end);
      const lines: ParsedDiffFile['hunks'][0]['lines'] = [];

      for (const line of body.split('\n')) {
        if (line.startsWith('+')) {
          lines.push({ type: 'add', content: line.substring(1) });
          insertions++;
        } else if (line.startsWith('-')) {
          lines.push({ type: 'del', content: line.substring(1) });
          deletions++;
        } else if (line.startsWith(' ') || line === '') {
          lines.push({ type: 'ctx', content: line.substring(1) || '' });
        }
      }

      hunks.push({ header: hunkHeaders[i]!.header, lines });
    }

    files.push({ path: status === 'deleted' ? aPath : bPath, status, insertions, deletions, hunks });
  }

  return files;
}

export async function getParsedDiff(
  vaultRoot: string,
  commitHash: string,
): Promise<ParsedDiff> {
  if (!(await isGitRepo(vaultRoot))) {
    return { files: [], stats: { additions: 0, deletions: 0, filesChanged: 0 } };
  }

  const git = getGit(vaultRoot);
  const raw = await git.diff([await diffBase(git, commitHash), commitHash]);
  const files = parseDiffOutput(raw);

  return {
    files,
    stats: {
      additions: files.reduce((s, f) => s + f.insertions, 0),
      deletions: files.reduce((s, f) => s + f.deletions, 0),
      filesChanged: files.length,
    },
  };
}

export async function pushBranch(
  vaultRoot: string,
  remote: string = 'origin',
): Promise<PushResult> {
  if (!(await isGitRepo(vaultRoot))) {
    return { pushed: false, remote: '', branch: '', message: 'Not a git repository' };
  }

  const git = getGit(vaultRoot);
  const branches = await git.branch();
  const branch = branches.current;

  try {
    const remotes = await git.getRemotes(true);
    const hasRemote = remotes.some(r => r.name === remote);
    if (!hasRemote) {
      return { pushed: false, remote, branch, message: `Remote "${remote}" not configured. Add a remote first.` };
    }

    await git.push(remote, branch, ['--set-upstream']);
    return { pushed: true, remote, branch, message: `Pushed ${branch} to ${remote}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { pushed: false, remote, branch, message: `Push failed: ${msg}` };
  }
}

export async function getDiffSummary(
  vaultRoot: string,
  baseBranch?: string,
): Promise<PRSubmission['diff']> {
  if (!(await isGitRepo(vaultRoot))) {
    return { filesAdded: [], filesModified: [], filesDeleted: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const git = getGit(vaultRoot);
  const branches = await git.branch();
  const current = branches.current;
  const base = baseBranch || branches.all.find(b => b === 'main' || b === 'master') || 'main';

  if (current === base) {
    const status = await git.status();
    return {
      filesAdded: status.created,
      filesModified: status.modified,
      filesDeleted: status.deleted,
      totalAdditions: 0,
      totalDeletions: 0,
    };
  }

  try {
    // Git reads a leading dash as an option, and --output=<file> would write that file
    if (base.startsWith('-')) throw new Error(`Invalid branch name: ${base}`);
    const range = `${base}...${current}`;
    const diff = await git.diffSummary([range]);
    // Line counts cannot tell a new page from one that only gained lines, so ask git which is which
    const added = new Set((await git.raw(['diff', '--name-only', '--diff-filter=A', range])).split('\n'));
    const deleted = new Set((await git.raw(['diff', '--name-only', '--diff-filter=D', range])).split('\n'));
    const filesAdded: string[] = [];
    const filesModified: string[] = [];
    const filesDeleted: string[] = [];
    let totalAdditions = 0;
    let totalDeletions = 0;

    for (const f of diff.files) {
      totalAdditions += 'insertions' in f ? f.insertions : 0;
      totalDeletions += 'deletions' in f ? f.deletions : 0;

      if (f.file.includes('=>')) {
        filesModified.push(f.file);
      } else if (added.has(f.file)) {
        filesAdded.push(f.file);
      } else if (deleted.has(f.file)) {
        filesDeleted.push(f.file);
      } else {
        filesModified.push(f.file);
      }
    }

    return { filesAdded, filesModified, filesDeleted, totalAdditions, totalDeletions };
  } catch {
    return { filesAdded: [], filesModified: [], filesDeleted: [], totalAdditions: 0, totalDeletions: 0 };
  }
}

export async function submitForReview(
  vaultRoot: string,
  description?: string,
): Promise<PRSubmission> {
  if (!(await isGitRepo(vaultRoot))) {
    throw new Error('Not a git repository');
  }

  const git = getGit(vaultRoot);
  const branches = await git.branch();
  let currentBranch = branches.current;
  const baseBranch = branches.all.find(b => b === 'main' || b === 'master') || 'main';

  if (currentBranch === baseBranch) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    const sessionBranch = `wiki/session-${ts}`;
    await git.checkoutLocalBranch(sessionBranch);
    currentBranch = sessionBranch;
  }

  if (description) {
    ensureVaultGitignore(vaultRoot);
    const paths = await vaultPaths(vaultRoot);
    if ((await git.status(paths)).files.length > 0) {
      await git.add(paths);
      await git.commit(`wiki: feat(submit): ${description}`, paths);
    }
  }

  const diff = await getDiffSummary(vaultRoot, baseBranch);

  let pushed = false;
  let pushMessage = 'No remote configured';
  try {
    const remotes = await git.getRemotes(true);
    if (remotes.length > 0) {
      const remote = remotes[0]!.name;
      await git.push(remote, currentBranch, ['--set-upstream']);
      pushed = true;
      pushMessage = `Pushed to ${remote}/${currentBranch}`;
    }
  } catch (err) {
    pushMessage = `Push failed: ${err instanceof Error ? err.message : String(err)}`;
  }

  return { branch: currentBranch, baseBranch, pushed, pushMessage, diff };
}

let migrating = false;

export async function migrateHistoryToGit(
  config: VaultConfig,
): Promise<{ migrated: number; skipped: number; message: string }> {
  const historyLogPath = join(config.root, '.wikimem', 'history', 'log.json');
  if (!existsSync(historyLogPath)) {
    return { migrated: 0, skipped: 0, message: 'No history log found' };
  }

  const git = getGit(config.root);
  if (!(await isGitRepo(config.root))) {
    return { migrated: 0, skipped: 0, message: 'Not a git repository' };
  }

  const logData = JSON.parse(readFileSync(historyLogPath, 'utf-8'));
  const entries: Array<{ id: string; timestamp: string; automation: string; summary: string; filesChanged: string[] }> = logData.entries ?? [];

  if (entries.length === 0) {
    return { migrated: 0, skipped: 0, message: 'No history entries to migrate' };
  }

  const snapshotsDir = join(config.root, '.wikimem', 'history', 'snapshots');
  let migrated = 0;
  let skipped = 0;

  const sorted = [...entries].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  const { cpSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const wikiDir = config.wikiDir;
  const clearPages = (): void => {
    for (const page of listWikiPages(wikiDir)) rmSync(page, { force: true });
  };

  // A second run would take the snapshot now in wiki/ for today's pages
  if (migrating) {
    return { migrated: 0, skipped: 0, message: 'A migration is already running' };
  }

  // The loop rewrites wiki/ once per snapshot, so keep today's pages and put them back when it ends
  const currentPages = listWikiPages(wikiDir).map((path) => ({ path, content: readFileSync(path) }));
  migrating = true;

  try {
    // Each migrated commit names its snapshot, so a second run, or a retry after a failure, skips it
    const committedLines = new Set((await git.raw(['log', '--all', '--format=%B'])).split('\n'));

    for (const entry of sorted) {
      if (committedLines.has(`Snapshot: ${entry.id}`)) {
        skipped++;
        continue;
      }

      const snapDir = join(snapshotsDir, entry.id);
      // Snapshot paths are relative to wiki/ (see recordSnapshot); skip a snapshot that has lost a page
      const snapPages = entry.filesChanged ?? [];
      if (snapPages.length === 0 || snapPages.some((rel) => !existsSync(join(snapDir, rel)))) {
        skipped++;
        continue;
      }

      clearPages();
      for (const rel of snapPages) {
        const destPath = join(wikiDir, rel);
        mkdirSync(join(destPath, '..'), { recursive: true });
        cpSync(join(snapDir, rel), destPath);
      }

      await git.add(await vaultPaths(config.root));
      const commitDate = new Date(entry.timestamp).toISOString();
      const message = `wiki: ${entry.automation}: ${entry.summary}`;
      await git.raw([
        'commit', '--allow-empty',
        '-m', message,
        '-m', `Snapshot: ${entry.id}`,
        '--date', commitDate,
      ]);

      migrated++;
    }
  } finally {
    migrating = false;
    clearPages();
    for (const page of currentPages) {
      mkdirSync(join(page.path, '..'), { recursive: true });
      writeFileSync(page.path, page.content);
    }
  }

  return {
    migrated,
    skipped,
    message: `Migrated ${migrated} snapshots as git commits (${skipped} skipped)`,
  };
}

export async function getGraphAtCommit(
  vaultRoot: string,
  commitHash: string,
): Promise<GraphSnapshot> {
  if (!(await isGitRepo(vaultRoot))) return { nodes: [], links: [] };

  const git = getGit(vaultRoot);
  try {
    // Git runs in the vault, so ls-tree paths are relative to it even when the vault is a subdirectory
    const tree = await git.raw(['ls-tree', '-r', '--name-only', commitHash, '--', 'wiki']);
    const wikiFiles = tree.split('\n').filter(f => f.endsWith('.md'));

    const nodes: GraphNodeSnapshot[] = [];
    const links: Array<{ source: string; target: string }> = [];
    const titleToId = new Map<string, string>();
    const pageData: Array<{ id: string; title: string; category: string; wikilinks: string[] }> = [];

    for (const filePath of wikiFiles) {
      try {
        const content = await git.show([`${commitHash}:./${filePath}`]);
        const parts = filePath.split('/');
        const filename = parts[parts.length - 1] ?? '';
        const id = filename.replace('.md', '');
        // Find category: the directory after "wiki/" in the path
        const wikiIdx = parts.indexOf('wiki');
        const category = wikiIdx >= 0 && parts.length > wikiIdx + 2
          ? (parts[wikiIdx + 1] ?? 'page')
          : 'page';

        let title = id;
        const titleMatch = content.match(/^title:\s*["']?(.+?)["']?\s*$/m);
        if (titleMatch?.[1]) title = titleMatch[1];

        const wikilinks: string[] = [];
        const linkRegex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
        let match;
        while ((match = linkRegex.exec(content)) !== null) {
          const target = wikilinkTarget(match[1] ?? ''); // '' for [[#heading]] on the same page
          if (target) wikilinks.push(target);
        }

        pageData.push({ id, title, category, wikilinks });
        titleToId.set(title, id);
        titleToId.set(title.toLowerCase(), id);
        titleToId.set(id, id);
        titleToId.set(id.toLowerCase(), id);
      } catch {
        // file may not exist at this commit
      }
    }

    const inDegree = new Map<string, number>();
    for (const page of pageData) {
      nodes.push({ id: page.id, title: page.title, category: page.category, linksIn: 0 });
      for (const link of page.wikilinks) {
        const targetId = titleToId.get(link) ?? titleToId.get(link.toLowerCase())
          ?? titleToId.get(link.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        if (targetId && targetId !== page.id) {
          links.push({ source: page.id, target: targetId });
          inDegree.set(targetId, (inDegree.get(targetId) ?? 0) + 1);
        }
      }
    }

    for (const node of nodes) {
      node.linksIn = inDegree.get(node.id) ?? 0;
    }

    return { nodes, links };
  } catch {
    return { nodes: [], links: [] };
  }
}
