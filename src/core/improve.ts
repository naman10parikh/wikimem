import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import type { LLMProvider } from '../providers/types.js';
import type { VaultConfig } from './vault.js';
import { listWikiPages, readWikiPage, writeWikiPage, getVaultStats, extractWikilinks, wikilinkTarget } from './vault.js';
import { lintWiki } from './lint.js';
import { appendLog } from './log-manager.js';
import { scorePage, MAX_SCORE, buildIncomingLinksMap } from './observer.js';

export interface ImproveAction {
  type: 'reorganize' | 'cross-link' | 'flag-contradiction' | 'suggest-page' | 'cleanup';
  description: string;
  applied: boolean;
}

export interface ImproveResult {
  score: number;
  dimensions: Record<string, number>;
  actions: ImproveAction[];
}

interface ImproveOptions {
  threshold: number;
  dryRun: boolean;
  /** Only propose and apply actions for the page with this title or file name */
  page?: string;
}

export async function improveWiki(
  config: VaultConfig,
  provider: LLMProvider,
  options: ImproveOptions,
): Promise<ImproveResult> {
  // Phase 1: Score — evaluate wiki quality across dimensions
  // Uses the shared observer scorePage() so both automation-2 (observer) and
  // automation-3 (improve) report the same quality numbers.
  const lintResult = await lintWiki(config, provider, { fix: false });

  const pages = listWikiPages(config.wikiDir);
  const pageCount = pages.length;

  // Build shared incoming-links map (needed by scorePage)
  const incomingLinks = buildIncomingLinksMap(pages);

  // Aggregate per-page scores from the canonical observer scorer into 5 dimensions
  const pageScores = pages.map((p) => {
    try { return scorePage(p, incomingLinks); } catch { return null; }
  }).filter(Boolean) as Array<ReturnType<typeof scorePage>>;

  const avgScoreNorm = pageScores.length > 0
    ? pageScores.reduce((s, ps) => s + (ps.score / MAX_SCORE) * 100, 0) / pageScores.length
    : 0;
  const avgFreshness = pageScores.length > 0
    ? pageScores.reduce((s, ps) => s + (ps.breakdown.freshness / 3) * 100, 0) / pageScores.length
    : 100;
  const avgCrossLink = pageScores.length > 0
    ? pageScores.reduce((s, ps) => s + (ps.breakdown.crossReferencing / 4) * 100, 0) / pageScores.length
    : 100;
  const avgOrg = pageScores.length > 0
    ? pageScores.reduce((s, ps) => s + (ps.breakdown.readability / 3) * 100, 0) / pageScores.length
    : 100;

  const stats = getVaultStats(config);
  const coverage = calculateCoverage(config, pageCount, stats);

  const dimensions: Record<string, number> = {
    coverage: Math.round(coverage),
    consistency: Math.max(0, 100 - lintResult.issues.filter((i) => i.category === 'contradiction').length * 15),
    crossLinking: Math.round(avgCrossLink),
    freshness: Math.round(avgFreshness),
    organization: Math.round(avgOrg),
  };

  // Overall score: weighted blend of per-page quality norm (60%) + dimension avg (40%)
  const dimAvg = Math.round(
    Object.values(dimensions).reduce((sum, s) => sum + s, 0) / Object.keys(dimensions).length,
  );
  const score = Math.round(avgScoreNorm * 0.6 + dimAvg * 0.4);

  // Phase 2: Decide — if score >= threshold, no action needed
  if (score >= options.threshold) {
    appendLog(config.logPath, `improve | score ${score}/100`, `Above threshold (${options.threshold}). No changes needed.`);
    return { score, dimensions, actions: [] };
  }

  // Phase 3: Improve — use LLM Council to propose improvements
  let scopedLint: { issues: typeof lintResult.issues } = lintResult;
  if (options.page) {
    const target = options.page.toLowerCase();
    const targetPaths = new Set(
      pageScores
        .filter((ps) => String(ps.title).toLowerCase() === target || basename(ps.page, '.md').toLowerCase() === target)
        .map((ps) => ps.page),
    );
    scopedLint = { issues: lintResult.issues.filter((i) => i.page !== undefined && targetPaths.has(i.page)) };
  }
  const actions = await proposeImprovements(config, provider, scopedLint, dimensions, !options.page);

  // Phase 4: Apply (unless dry-run)
  if (!options.dryRun) {
    for (const action of actions) {
      try {
        await applyAction(action, config, provider);
        action.applied = true;
      } catch {
        // Non-fatal: log but continue with remaining actions
        action.applied = false;
      }
    }
  }

  const appliedCount = actions.filter((a) => a.applied).length;

  appendLog(
    config.logPath,
    `improve | score ${score}/100`,
    `${options.dryRun ? actions.length : appliedCount} improvement(s) ${options.dryRun ? 'proposed' : 'applied'}. Dimensions: ${JSON.stringify(dimensions)}`,
  );

  if (appliedCount > 0) {
    try {
      const { autoCommit } = await import('./git.js');
      await autoCommit(
        config.root,
        'improve',
        `${appliedCount} improvements applied (score ${score}/100)`,
        `Dimensions: ${JSON.stringify(dimensions)}`,
      );
    } catch {
      // Git commit failure is non-fatal
    }

    // Record history snapshot for time-lapse
    try {
      const { recordSnapshot } = await import('./history.js');
      recordSnapshot(config, 'improve', `Improved wiki: score ${score}/100, ${appliedCount} actions applied`);
    } catch {
      // History recording is optional
    }
  }

  return { score, dimensions, actions };
}

/** Coverage: fraction of expected pages that exist. Accepts pre-fetched stats to avoid double-read. */
function calculateCoverage(config: VaultConfig, pageCount: number, stats: ReturnType<typeof getVaultStats>): number {
  void config; // kept in signature for future per-vault tuning
  if (stats.sourceCount === 0) return 0;
  // Rough heuristic: each source should produce ~3 pages
  const expectedPages = stats.sourceCount * 3;
  return Math.min(100, Math.round((pageCount / expectedPages) * 100));
}

async function proposeImprovements(
  config: VaultConfig,
  provider: LLMProvider,
  lintResult: { issues: Array<{ category: string; message: string; page?: string }> },
  dimensions: Record<string, number>,
  wikiWide: boolean,
): Promise<ImproveAction[]> {
  const actions: ImproveAction[] = [];

  // Generate actions from lint issues
  for (const issue of lintResult.issues.slice(0, 10)) {
    switch (issue.category) {
      case 'orphan':
        actions.push({
          type: 'cross-link',
          description: `Add inbound links to orphan page: ${issue.page ?? 'unknown'}`,
          applied: false,
        });
        break;
      case 'missing-link':
        actions.push({
          type: 'suggest-page',
          description: `Create missing page referenced by broken wikilink: ${issue.message}`,
          applied: false,
        });
        break;
      case 'no-summary':
        actions.push({
          type: 'cleanup',
          description: `Add frontmatter summary to: ${issue.page ?? 'unknown'}`,
          applied: false,
        });
        break;
      case 'empty':
        actions.push({
          type: 'cleanup',
          description: `Expand or remove near-empty page: ${issue.page ?? 'unknown'}`,
          applied: false,
        });
        break;
    }
  }

  // If cross-linking score is low, suggest connections
  if (wikiWide && (dimensions['crossLinking'] ?? 0) < 60) {
    actions.push({
      type: 'cross-link',
      description: 'Wiki has few cross-references. Consider adding [[wikilinks]] between related pages.',
      applied: false,
    });
  }

  return actions;
}

// calculateFreshness, calculateCrossLinking, and calculateOrganization were removed
// when the scorer was unified with observer.scorePage() (CP117). Those dimensions
// are now derived from the per-page breakdown fields in scorePage output.

/** The first sentence of a page's text, on one line and without its headings, for the summary field */
function firstSentenceOf(markdown: string): string {
  const prose = markdown
    .split('\n')
    .filter((line) => !/^\s*#{1,6}\s/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (prose.split(/[.!?]\s/)[0] ?? '').substring(0, 120);
}

async function applyAction(
  action: ImproveAction,
  config: VaultConfig,
  provider: LLMProvider,
): Promise<void> {
  switch (action.type) {
    case 'cross-link': {
      const orphanMatch = action.description.match(/orphan page: (.+)$/);
      if (orphanMatch?.[1]) {
        const orphanPath = orphanMatch[1];
        // Resolve page title from file — never write raw file paths as wikilinks
        let linkTitle: string;
        if (existsSync(orphanPath)) {
          try {
            const page = readWikiPage(orphanPath);
            linkTitle = page.title;
          } catch {
            linkTitle = basename(orphanPath, extname(orphanPath));
          }
        } else {
          linkTitle = basename(orphanPath, extname(orphanPath));
        }
        if (existsSync(config.indexPath)) {
          const indexContent = readFileSync(config.indexPath, 'utf-8');
          if (!indexContent.includes(`[[${linkTitle}]]`)) {
            const updatedIndex = indexContent + `\n- [[${linkTitle}]]\n`;
            writeFileSync(config.indexPath, updatedIndex, 'utf-8');
          }
        } else {
          throw new Error('No index.md to link the orphan page from');
        }
      } else {
        throw new Error('A general suggestion: a person has to choose the links');
      }
      break;
    }
    case 'cleanup': {
      const pageMatch = action.description.match(/to: (.+)$/);
      if (!pageMatch?.[1]) throw new Error('A person has to expand or remove this page');
      if (pageMatch?.[1]) {
        const targetPath = pageMatch[1];
        // If the description contains a file path, apply directly
        if (existsSync(targetPath)) {
          const page = readWikiPage(targetPath);
          if (!page.frontmatter['summary']) {
            const summary = firstSentenceOf(page.content);
            if (!summary) throw new Error(`No text to summarize in ${targetPath}`);
            page.frontmatter['summary'] = summary;
            writeWikiPage(targetPath, page.content, page.frontmatter);
          }
        } else {
          // Fallback: match by title across all pages
          const pages = listWikiPages(config.wikiDir);
          for (const pagePath of pages) {
            try {
              const page = readWikiPage(pagePath);
              if (page.title === targetPath && !page.frontmatter['summary']) {
                page.frontmatter['summary'] = firstSentenceOf(page.content);
                writeWikiPage(pagePath, page.content, page.frontmatter);
              }
            } catch {
              // Skip unreadable pages
            }
          }
        }
      }
      break;
    }
    case 'suggest-page': {
      // The description ends with the lint message, which names the link last: non-existent "[[Link]]"
      const linkMatch = action.description.match(/non-existent "\[\[([^\]]+)\]\]"$/);
      const missingTitle = wikilinkTarget(linkMatch?.[1] ?? '');
      if (!missingTitle) break;
      const slug = missingTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!slug) throw new Error(`Cannot make a file name from "${missingTitle}"`);
      const targetPath = join(config.wikiDir, 'concepts', `${slug}.md`);
      if (existsSync(targetPath)) break;

      // Gather context from pages that reference this missing link
      const namesMissing = (text: string): boolean =>
        extractWikilinks(text).some((l) => wikilinkTarget(l).toLowerCase() === missingTitle.toLowerCase());
      const pages = listWikiPages(config.wikiDir);
      const contextSnippets: string[] = [];
      for (const p of pages) {
        try {
          const page = readWikiPage(p);
          if (namesMissing(page.content)) {
            const lines = page.content.split('\n');
            for (const line of lines) {
              if (namesMissing(line)) {
                contextSnippets.push(`From "${page.title}": ${line.trim()}`);
              }
            }
          }
        } catch { /* skip */ }
      }

      const resp = await provider.chat([
        { role: 'system', content: 'You are a wiki editor. Generate a concise wiki page (100-300 words) based on context from pages that reference this topic. Use markdown. Include a one-sentence summary. Do not include frontmatter.' },
        { role: 'user', content: `Create a wiki page for "${missingTitle}".\n\nContext from linking pages:\n${contextSnippets.slice(0, 8).join('\n')}` },
      ], { maxTokens: 600, temperature: 0.3 });

      const today = new Date().toISOString().split('T')[0];
      const summary = firstSentenceOf(resp.content);
      const fm: Record<string, unknown> = {
        title: missingTitle,
        type: 'concept',
        created: today,
        updated: today,
        tags: [],
        sources: [],
        related: [],
        summary,
      };
      writeWikiPage(targetPath, `\n# ${missingTitle}\n\n${resp.content}\n`, fm);
      break;
    }
    case 'reorganize': {
      // Identify near-duplicate or closely related pages and suggest merges
      const pages = listWikiPages(config.wikiDir);
      const pageSummaries: string[] = [];
      for (const p of pages.slice(0, 40)) {
        try {
          const page = readWikiPage(p);
          const summary = (page.frontmatter['summary'] as string) || page.content.substring(0, 80);
          pageSummaries.push(`- ${page.title}: ${summary}`);
        } catch { /* skip */ }
      }

      const resp = await provider.chat([
        { role: 'system', content: 'You are a wiki organizer. Analyze the page list and suggest 1-3 concrete reorganization actions. For each, output exactly: ACTION: merge|split|rename, PAGES: page1, page2, REASON: why. Keep it brief.' },
        { role: 'user', content: `Wiki pages:\n${pageSummaries.join('\n')}` },
      ], { maxTokens: 400, temperature: 0.2 });

      // Update the action description with the LLM's suggestions
      action.description += ` — LLM suggestions: ${resp.content.substring(0, 300)}`;
      // Reorganize actions are advisory — they update the description but don't auto-apply file changes
      break;
    }
    case 'flag-contradiction': {
      // Find pages that discuss the same topic and check for conflicting claims
      const pages = listWikiPages(config.wikiDir);
      const pageContents: Array<{ title: string; excerpt: string; path: string }> = [];
      for (const p of pages.slice(0, 30)) {
        try {
          const page = readWikiPage(p);
          pageContents.push({
            title: page.title,
            excerpt: page.content.substring(0, 400),
            path: p,
          });
        } catch { /* skip */ }
      }

      // Group by shared wikilinks to find topically related pages
      const linkMap = new Map<string, string[]>();
      for (const p of pageContents) {
        const links = extractWikilinks(p.excerpt);
        for (const link of links) {
          if (!linkMap.has(link)) linkMap.set(link, []);
          linkMap.get(link)!.push(p.title);
        }
      }
      const overlapping = [...linkMap.entries()]
        .filter(([, titles]) => titles.length >= 2)
        .slice(0, 5);

      if (overlapping.length === 0) break;

      const pairsText = overlapping.map(([topic, titles]) =>
        `Topic "[[${topic}]]" discussed in: ${titles.join(', ')}`
      ).join('\n');

      const excerptText = pageContents
        .filter(p => overlapping.some(([, titles]) => titles.includes(p.title)))
        .map(p => `## ${p.title}\n${p.excerpt}`)
        .join('\n\n');

      const resp = await provider.chat([
        { role: 'system', content: 'You are a fact-checker for a wiki. Given overlapping pages, identify any contradictions or inconsistencies between them. For each contradiction found, output: CONFLICT: page1 vs page2 — description. If no contradictions, say "No contradictions found."' },
        { role: 'user', content: `Pages with shared topics:\n${pairsText}\n\nExcerpts:\n${excerptText}` },
      ], { maxTokens: 500, temperature: 0.1 });

      action.description += ` — ${resp.content.substring(0, 300)}`;
      break;
    }
  }
}

