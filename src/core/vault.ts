import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve, basename, dirname, extname } from 'node:path';
import matter from 'gray-matter';

export interface WikiPage {
  path: string;
  title: string;
  content: string;
  frontmatter: Record<string, unknown>;
  wikilinks: string[];
  wordCount: number;
}

export interface VaultStats {
  pageCount: number;
  wordCount: number;
  sourceCount: number;
  wikilinks: number;
  orphanPages: number;
  lastUpdated: string;
}

export interface VaultConfig {
  root: string;
  rawDir: string;
  wikiDir: string;
  schemaPath: string;
  indexPath: string;
  logPath: string;
  configPath: string;
}

export function getVaultConfig(root: string): VaultConfig {
  return {
    root,
    rawDir: join(root, 'raw'),
    wikiDir: join(root, 'wiki'),
    schemaPath: join(root, 'AGENTS.md'),
    indexPath: join(root, 'wiki', 'index.md'),
    logPath: join(root, 'wiki', 'log.md'),
    configPath: join(root, 'config.yaml'),
  };
}

export function ensureVaultDirs(config: VaultConfig): void {
  const dirs = [config.rawDir, config.wikiDir];
  for (const dir of dirs) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Splits a page into its details (front matter) and its text. gray-matter takes the word after the first --- for a
 * language and runs what follows "---js" as a program, but a page can hold text from anyone: only YAML and JSON are
 * read, and every other start is text. So is a first block without details, such as a heading between two rules.
 * Pass {} as options to skip gray-matter's cache.
 */
export function parsePage(raw: string, options?: object): Pick<matter.GrayMatterFile<string>, 'data' | 'content'> {
  const text = raw.replace(/^\u{feff}/u, '');
  const language = /^---([^\r\n]*)/.exec(text)?.[1]?.trim() ?? '';
  if (/^(ya?ml|json)?$/.test(language)) {
    const { data, content } = matter(text, options);
    const isMap = Object.prototype.toString.call(data) === '[object Object]';
    if (isMap && (Object.keys(data).length > 0 || /^---\s*\n---/.test(text))) return { data, content };
  }
  return { data: {}, content: text };
}

export function readWikiPage(filePath: string): WikiPage {
  const raw = readFileSync(filePath, 'utf-8');
  const { data, content } = parsePage(raw);
  const wikilinks = extractWikilinks(content);
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  // YAML reads `title: 1984` as a number and `title: 2026-01-05` as a Date
  const rawTitle: unknown = data['title'] ?? basename(filePath, extname(filePath));
  const title = rawTitle instanceof Date ? rawTitle.toISOString().slice(0, 10) : String(rawTitle);

  return {
    path: filePath,
    title,
    content,
    frontmatter: structuredClone(data), // gray-matter caches data by file text; a caller's edits must not reach later reads
    wikilinks,
    wordCount,
  };
}

/**
 * A page to show or to list. When its front matter is broken (a colon in the title is enough), readWikiPage throws the
 * first time it reads that text. Here the page then goes by its file name, with its whole text.
 */
export function readPageToShow(filePath: string): WikiPage {
  try {
    return readWikiPage(filePath);
  } catch {
    const content = readFileSync(filePath, 'utf-8');
    return {
      path: filePath,
      title: basename(filePath, extname(filePath)),
      content,
      frontmatter: {},
      wikilinks: extractWikilinks(content),
      wordCount: content.split(/\s+/).filter(Boolean).length,
    };
  }
}

export function writeWikiPage(
  filePath: string,
  content: string,
  frontmatter: Record<string, unknown>,
): void {
  const dir = join(filePath, '..');
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  // As an object: in a bare string, gray-matter takes lines between two rules (---) at the start for front matter
  const output = matter.stringify({ content }, frontmatter);
  writeFileSync(filePath, output, 'utf-8');
}

/** Version entry stored in .wikimem/versions/wiki/<path of the page>.versions.json */
export interface PageVersion {
  version: number;
  timestamp: string;
  content: string;
  frontmatter: Record<string, unknown>;
  source?: string;
  actor?: string;
}

/** Where a page's earlier versions are kept. Its whole path under wiki/ counts: two folders can each have an apple.md */
function versionsFileOf(vaultRoot: string, page: string): string {
  const wikiDir = resolve(vaultRoot, 'wiki');
  const path = relative(wikiDir, resolve(wikiDir, page)).replace(/\.md$/, '');
  return join(vaultRoot, '.wikimem', 'versions', 'wiki', `${path}.versions.json`);
}

/**
 * Write a wiki page with temporal versioning (COMP-MP-002 + COMP-MP-005).
 * - Adds `learned_at`, `fact_version`, `ingest_session` to frontmatter
 * - If the page already exists, archives the previous version to .wikimem/versions/
 * - Maintains `previous_versions` count in frontmatter
 */
export function writeWikiPageVersioned(
  filePath: string,
  content: string,
  frontmatter: Record<string, unknown>,
  vaultRoot: string,
  options?: { source?: string; actor?: string; sessionId?: string },
): void {
  const now = new Date().toISOString();
  const versionsFile = versionsFileOf(vaultRoot, filePath);

  // Load existing versions. A new page has none: a file under its name alone holds those of another page
  const versions = existsSync(filePath) || existsSync(versionsFile) ? readPageVersions(vaultRoot, filePath) : [];

  // If the page already exists, archive the current content as a version
  if (existsSync(filePath)) {
    let existing: Pick<WikiPage, 'content' | 'frontmatter'>;
    try {
      existing = readWikiPage(filePath);
    } catch {
      // Broken front matter (a colon in a title is enough): keep the whole file, since the new page replaces it
      existing = { content: readFileSync(filePath, 'utf-8'), frontmatter: {} };
    }
    versions.push({
      version: versions.length + 1,
      timestamp: (existing.frontmatter['updated'] as string) ?? (existing.frontmatter['learned_at'] as string) ?? now,
      content: existing.content,
      frontmatter: existing.frontmatter,
      source: (existing.frontmatter['sources'] as string[])?.[0],
      actor: (existing.frontmatter['added_by'] as string) ?? 'unknown',
    });
  }

  const newVersion = versions.length + 1;

  // Enrich frontmatter with temporal fields
  frontmatter['learned_at'] = now;
  frontmatter['fact_version'] = newVersion;
  frontmatter['previous_versions'] = versions.length;
  if (options?.sessionId) {
    frontmatter['ingest_session'] = options.sessionId;
  }
  if (options?.actor) {
    frontmatter['added_by'] = options.actor;
  }

  // Write the page
  writeWikiPage(filePath, content, frontmatter);

  // Persist version history
  mkdirSync(dirname(versionsFile), { recursive: true });
  writeFileSync(versionsFile, JSON.stringify(versions, null, 2), 'utf-8');
}

/**
 * Read version history for a page: its full path, or its path under wiki/ with or without .md. Versions were once kept
 * under the file name alone. Such a file is only read, and only for a page without a file of its own.
 */
export function readPageVersions(vaultRoot: string, page: string): PageVersion[] {
  const underItsName = join(vaultRoot, '.wikimem', 'versions', `${basename(page, '.md')}.versions.json`);
  const versionsFile = [versionsFileOf(vaultRoot, page), underItsName].find((path) => existsSync(path));
  if (!versionsFile) return [];
  try {
    return JSON.parse(readFileSync(versionsFile, 'utf-8')) as PageVersion[];
  } catch {
    return [];
  }
}

/** A page that moves or gets a new file name takes its version history along */
export function movePageVersions(vaultRoot: string, from: string, to: string): void {
  const [source, target] = [versionsFileOf(vaultRoot, from), versionsFileOf(vaultRoot, to)];
  if (source === target) return;
  const versions = readPageVersions(vaultRoot, from);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(versions, null, 2), 'utf-8');
  rmSync(source, { force: true });
}

export function listWikiPages(wikiDir: string): string[] {
  if (!existsSync(wikiDir)) return [];
  const pages: string[] = [];

  function walk(dir: string): void {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        walk(full);
      } else if (entry.endsWith('.md')) {
        pages.push(full);
      }
    }
  }

  walk(wikiDir);
  return pages;
}

export function extractWikilinks(content: string): string[] {
  const regex = /\[\[([^\]]+)\]\]/g;
  const links: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const link = match[1];
    if (link) links.push(link);
  }
  return [...new Set(links)];
}

/**
 * The page a wikilink names, without its |alias or #heading (Obsidian's rules); '' for [[#heading]] on the same page.
 * Inside a Markdown table the alias bar is written \|.
 */
export function wikilinkTarget(link: string): string {
  return (link.split(/\\?\|/)[0] ?? '').split('#')[0]!.trim();
}

export function getVaultStats(config: VaultConfig): VaultStats {
  const pages = listWikiPages(config.wikiDir);
  let totalWords = 0;
  let totalLinks = 0;
  let lastModifiedMs = 0;
  const allLinked = new Set<string>();
  const pageTitleMap = new Map<string, string>(); // path -> frontmatter title

  for (const pagePath of pages) {
    let page: WikiPage;
    try {
      page = readWikiPage(pagePath);
    } catch {
      continue; // broken YAML in one page must not hide the stats of all the others
    }
    totalWords += page.wordCount;
    // log.md also grows when someone only asks a question, so it does not count as an update
    if (pagePath !== config.logPath) lastModifiedMs = Math.max(lastModifiedMs, statSync(pagePath).mtimeMs);
    totalLinks += page.wikilinks.length;
    pageTitleMap.set(pagePath, page.title);
    for (const link of page.wikilinks) {
      allLinked.add(wikilinkTarget(link).toLowerCase());
    }
  }

  // Check both frontmatter title AND filename, in any case — wikilinks may use either
  const orphans = pages.filter((p) => {
    const fileName = basename(p, '.md');
    const title = pageTitleMap.get(p) ?? fileName;
    return !allLinked.has(title.toLowerCase()) && !allLinked.has(fileName.toLowerCase()) && fileName !== 'index' && fileName !== 'log';
  });

  const rawFiles = existsSync(config.rawDir)
    ? readdirSync(config.rawDir, { recursive: true }).filter(
        (f) => typeof f === 'string' && !f.startsWith('.') && !basename(f).startsWith('.') && !f.endsWith('.meta.json')
          && statSync(join(config.rawDir, f), { throwIfNoEntry: false })?.isFile(),
      ).length
    : 0;

  return {
    pageCount: pages.length,
    wordCount: totalWords,
    sourceCount: rawFiles,
    wikilinks: totalLinks,
    orphanPages: orphans.length,
    lastUpdated: lastModifiedMs > 0 ? new Date(lastModifiedMs).toISOString().split('T')[0] ?? '' : '',
  };
}

export function slugify(text: string): string {
  // A non-Latin title keeps its letters: dropping them gives different pages the same file name
  if (/[^\P{L}\p{Script=Latin}]/u.test(text)) {
    const slug = text
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-');
    // A file name holds 255 bytes and these letters take up to 4 each. A letter cut in half decodes as U+FFFD
    return Buffer.from(slug)
      .subarray(0, 200)
      .toString('utf-8')
      .replace(/\uFFFD+$/, '')
      .replace(/^-|-$/g, '');
  }
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 200) // The same limit: a longer name would not fit
    .replace(/^-|-$/g, '');
}

/** A page's file name. A title with no letters or digits, such as "===", has an empty slug: it gets a hash, not ".md" */
export function pageFileName(title: string): string {
  return `${slugify(title) || `untitled-${createHash('sha256').update(title).digest('hex').slice(0, 12)}`}.md`;
}

/** A title without case, spaces and the signs that spellings of one title differ in: "GPT-4" and "GPT 4" are one page */
function titleKey(title: string): string {
  return title.normalize('NFC').toLowerCase().replace(/[\s\p{Pd}\p{Pc}\p{Ps}\p{Pe}\p{Pi}\p{Pf}.,:;!?'"`&/\\|]+/gu, ' ').trim();
}

/**
 * Where a page with this title goes in a folder. Titles can share a file name: "C++" and "C#", "Müller" and "Möller".
 * The first keeps the plain name and the others get a hash, so no page is written over one with another title.
 */
export function pagePathFor(dir: string, title: string): string {
  const plain = join(dir, pageFileName(title));
  const hash = createHash('sha256').update(titleKey(title)).digest('hex').slice(0, 12);
  const own = join(dir, `${basename(plain, '.md')}-${hash}.md`);
  if (existsSync(own)) return own;
  return !existsSync(plain) || titleKey(readPageToShow(plain).title) === titleKey(title) ? plain : own;
}

export function toWikilink(title: string): string {
  return `[[${title}]]`;
}
