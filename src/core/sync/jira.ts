/**
 * Jira sync — fetches issues via Atlassian Cloud REST API v3, writes markdown to vault.
 * Uses OAuth access_token from .wikimem/tokens.json.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlatformSyncResult } from './index.js';
import type { SyncFilters, SyncPreviewResult, PreviewItem } from './sync-filters.js';
import { estimateTokens, formatCostEstimate } from './sync-filters.js';

export interface JiraSyncOptions {
  token: string;
  vaultRoot: string;
  /** Override auto-detected cloudId (skips accessible-resources call) */
  cloudId?: string;
  /** JQL filter override. Default: issues updated in last 7 days */
  jql?: string;
  /** Max issues to fetch per sync. Default: 50 */
  maxResults?: number;
  /** Only sync issues from these projects (keys like "ENG", "PROD") */
  projectKeys?: string[];
  /** Sync filter overrides */
  filters?: SyncFilters;
}

interface JiraAccessibleResource {
  id: string;
  name: string;
  url: string;
  scopes: string[];
}

interface JiraIssue {
  key: string;
  id: string;
  self: string;
  fields: {
    summary: string;
    status: { name: string };
    issuetype: { name: string };
    priority: { name: string } | null;
    assignee: { displayName: string } | null;
    reporter: { displayName: string } | null;
    labels: string[];
    description: JiraAdfNode | null;
    comment: {
      comments: JiraComment[];
      total: number;
    };
    created: string;
    updated: string;
    project: { key: string; name: string };
  };
}

interface JiraComment {
  author: { displayName: string };
  body: JiraAdfNode | null;
  created: string;
}

/** Atlassian Document Format node (simplified) */
interface JiraAdfNode {
  type: string;
  text?: string;
  content?: JiraAdfNode[];
  attrs?: { level?: number; text?: string; shortName?: string; url?: string };
  marks?: Array<{ type: string; attrs?: { href?: string } }>;
}

interface JiraSearchResponse {
  issues: JiraIssue[];
  /** Missing on the last page */
  nextPageToken?: string;
}

const ATLASSIAN_AUTH_API = 'https://api.atlassian.com/oauth/token/accessible-resources';

function jiraApi(cloudId: string): string {
  return `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3`;
}

async function atlassianFetch<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Jira API ${res.status}: ${res.statusText} (${url})`);
  }
  return res.json() as Promise<T>;
}

/** Resolve the first accessible Jira cloud instance for this token. */
async function resolveCloudId(token: string): Promise<string> {
  const resources = await atlassianFetch<JiraAccessibleResource[]>(ATLASSIAN_AUTH_API, token);
  if (resources.length === 0) {
    throw new Error('No accessible Jira sites found for this token.');
  }
  return resources[0]!.id;
}

/** Fetch up to maxResults issues. Jira may return fewer per page than asked, so follow nextPageToken. */
async function searchIssues(cloudId: string, token: string, jql: string, fields: string, maxResults: number): Promise<JiraIssue[]> {
  const issues: JiraIssue[] = [];
  let pageToken: string | undefined;
  do {
    const pageParam: string = pageToken ? `&nextPageToken=${encodeURIComponent(pageToken)}` : '';
    const pageSize = Math.min(maxResults - issues.length, 100);
    const url: string = `${jiraApi(cloudId)}/search/jql?jql=${encodeURIComponent(jql)}&maxResults=${pageSize}&fields=${fields}${pageParam}`;
    const page: JiraSearchResponse = await atlassianFetch<JiraSearchResponse>(url, token);
    issues.push(...page.issues);
    // An empty page or a repeated token would loop forever
    pageToken = page.issues.length > 0 && page.nextPageToken !== pageToken ? page.nextPageToken : undefined;
  } while (pageToken && issues.length < maxResults);
  return issues.slice(0, maxResults);
}

/** Flatten Atlassian Document Format (ADF) into plain markdown text. */
function adfToMarkdown(node: JiraAdfNode | null): string {
  if (!node) return '*No description*';
  if (node.text) return node.text;
  if (!node.content) return '';

  return node.content
    .map((child) => {
      switch (child.type) {
        case 'paragraph':
          return adfToMarkdown(child) + '\n';
        case 'heading': {
          const level = '#'.repeat(Math.min((child as { attrs?: { level?: number } }).attrs?.level ?? 3, 6));
          return `${level} ${adfToMarkdown(child)}\n`;
        }
        case 'bulletList':
          return (child.content ?? []).map((li) => `- ${adfToMarkdown(li)}`).join('\n') + '\n';
        case 'orderedList':
          return (child.content ?? []).map((li, i) => `${i + 1}. ${adfToMarkdown(li)}`).join('\n') + '\n';
        case 'listItem':
          return adfToMarkdown(child);
        case 'codeBlock':
          return '```\n' + adfToMarkdown(child) + '\n```\n';
        case 'blockquote':
          return adfToMarkdown(child)
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n') + '\n';
        case 'hardBreak':
          return '\n';
        case 'mention':
        case 'emoji':
          return child.attrs?.text ?? child.attrs?.shortName ?? '';
        case 'inlineCard':
          return child.attrs?.url ?? '';
        case 'blockCard':
        case 'embedCard':
          return child.attrs?.url ? `${child.attrs.url}\n` : '';
        case 'text': {
          const text = child.text ?? '';
          const href = child.marks?.find((m) => m.type === 'link')?.attrs?.href;
          return href && href !== text ? `[${text}](${href})` : text;
        }
        default:
          return adfToMarkdown(child);
      }
    })
    .join('');
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

function fm(fields: Record<string, string | number | string[]>): string {
  // YAML writes a quote inside a single-quoted string twice
  const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
  const lines = Object.entries(fields).map(([k, v]) => {
    if (Array.isArray(v)) return `${k}: [${v.map(quote).join(', ')}]`;
    return typeof v === 'number' ? `${k}: ${v}` : `${k}: ${quote(v)}`;
  });
  return ['---', ...lines, '---'].join('\n');
}

function issueToMarkdown(issue: JiraIssue): string {
  const { fields } = issue;
  const assignee = fields.assignee?.displayName ?? 'unassigned';
  const reporter = fields.reporter?.displayName ?? 'unknown';
  const priority = fields.priority?.name ?? 'none';

  const frontmatter = fm({
    addedBy: 'connector',
    source: 'jira',
    type: 'issue',
    state: fields.status.name,
    issueType: fields.issuetype.name,
    priority,
    assignee,
    reporter,
    labels: fields.labels,
    project: fields.project.key,
    jiraKey: issue.key,
    createdAt: fields.created,
    updatedAt: fields.updated,
  });

  const meta = [
    `**Status:** ${fields.status.name}`,
    `**Type:** ${fields.issuetype.name}`,
    `**Priority:** ${priority}`,
    `**Assignee:** ${assignee}`,
    `**Reporter:** ${reporter}`,
    `**Project:** ${fields.project.name} (${fields.project.key})`,
  ].join(' | ');

  const labelLine = fields.labels.length > 0 ? `**Labels:** ${fields.labels.join(', ')}\n\n` : '';
  const description = adfToMarkdown(fields.description);

  let commentsSection = '';
  if (fields.comment.comments.length > 0) {
    const commentLines = fields.comment.comments.map((c) => {
      const date = c.created.slice(0, 10);
      const body = adfToMarkdown(c.body);
      return `> **${c.author.displayName}** (${date}):\n> ${body.trim().replace(/\n/g, '\n> ')}`;
    });
    commentsSection = `\n## Comments\n\n${commentLines.join('\n\n')}\n`;
  }

  return [
    frontmatter,
    '',
    `# [${issue.key}] ${fields.summary}`,
    '',
    meta,
    '',
    labelLine + description,
    commentsSection,
    '---',
    `*Synced from Jira*`,
    '',
  ].join('\n');
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Build JQL query incorporating filters */
function buildJql(options: JiraSyncOptions): string {
  const filters = options.filters ?? {};
  const projectKeys = filters.projectKeys ?? options.projectKeys;

  if (options.jql) return options.jql;

  const parts: string[] = [];
  if (projectKeys?.length) {
    const projectFilter = projectKeys.map((k) => `"${k}"`).join(', ');
    parts.push(`project IN (${projectFilter})`);
  }
  if (filters.since) {
    const sinceDate = filters.since.slice(0, 10); // YYYY-MM-DD
    parts.push(`updated >= "${sinceDate}"`);
  } else {
    parts.push('updated >= -7d');
  }
  if (filters.query) {
    parts.push(`text ~ "${filters.query.replace(/"/g, '\\"')}"`);
  }
  return `${parts.join(' AND ')} ORDER BY updated DESC`;
}

/** Preview what Jira issues would be synced with the given filters */
export async function previewJira(options: JiraSyncOptions): Promise<SyncPreviewResult> {
  const errors: string[] = [];
  const filters = options.filters ?? {};

  let cloudId: string;
  try {
    cloudId = options.cloudId ?? await resolveCloudId(options.token);
  } catch (err: unknown) {
    errors.push(`Cloud ID resolution failed: ${err instanceof Error ? err.message : String(err)}`);
    return { provider: 'jira', totalItems: 0, items: [], estimatedTokens: 0, costEstimate: '0 tokens', errors };
  }

  const maxResults = filters.maxItems ?? options.maxResults ?? 50;
  const jql = buildJql(options);

  try {
    const issues = await searchIssues(cloudId, options.token, jql, 'summary,status,issuetype,priority,assignee,created,updated,project', maxResults);

    const items: PreviewItem[] = issues.map((issue) => ({
      id: issue.key,
      title: `[${issue.key}] ${issue.fields.summary}`,
      date: issue.fields.updated,
      type: issue.fields.issuetype.name.toLowerCase(),
      sizeEstimate: 1500,
      meta: {
        status: issue.fields.status.name,
        priority: issue.fields.priority?.name ?? 'none',
        project: issue.fields.project.key,
        assignee: issue.fields.assignee?.displayName ?? 'unassigned',
      },
    }));

    const totalChars = items.reduce((sum, i) => sum + i.sizeEstimate, 0);
    const tokens = estimateTokens(totalChars, items.length);

    return {
      provider: 'jira',
      totalItems: items.length, // Jira no longer returns a total
      items,
      estimatedTokens: tokens,
      costEstimate: formatCostEstimate(tokens),
      errors,
    };
  } catch (err: unknown) {
    errors.push(`Preview failed: ${err instanceof Error ? err.message : String(err)}`);
    return { provider: 'jira', totalItems: 0, items: [], estimatedTokens: 0, costEstimate: '0 tokens', errors };
  }
}

export async function syncJira(options: JiraSyncOptions): Promise<PlatformSyncResult> {
  const start = Date.now();
  const errors: string[] = [];
  let filesWritten = 0;
  const filters = options.filters ?? {};

  // Preview mode
  if (filters.preview) {
    const preview = await previewJira(options);
    return { provider: 'jira', filesWritten: 0, errors: preview.errors, duration: Date.now() - start };
  }

  const date = new Date().toISOString().slice(0, 10);
  const outDir = join(options.vaultRoot, 'raw', date);
  ensureDir(outDir);

  // Step 1: Resolve cloud ID
  let cloudId: string;
  try {
    cloudId = options.cloudId ?? await resolveCloudId(options.token);
  } catch (err: unknown) {
    errors.push(`Cloud ID resolution failed: ${err instanceof Error ? err.message : String(err)}`);
    return { provider: 'jira', filesWritten, errors, duration: Date.now() - start };
  }

  // Step 2: Build JQL and fetch issues
  const maxResults = filters.maxItems ?? options.maxResults ?? 50;
  const jql = buildJql(options);

  try {
    const issues = await searchIssues(cloudId, options.token, jql, 'summary,status,issuetype,priority,assignee,reporter,labels,description,comment,created,updated,project', maxResults);

    for (const issue of issues) {
      const filename = `jira-${issue.key.toLowerCase()}-${slugify(issue.fields.summary)}.md`;
      writeFileSync(join(outDir, filename), issueToMarkdown(issue), 'utf-8');
      filesWritten++;
    }
  } catch (err: unknown) {
    errors.push(`Issues fetch failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { provider: 'jira', filesWritten, errors, duration: Date.now() - start };
}
