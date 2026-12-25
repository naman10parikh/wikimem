/**
 * Linear sync — fetches issues and projects via GraphQL, writes markdown to vault.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SyncFilters, SyncPreviewResult, PreviewItem } from './sync-filters.js';
import { estimateTokens, formatCostEstimate, isAfterSince } from './sync-filters.js';

export interface LinearSyncOptions {
  token: string;
  vaultRoot: string;
  maxIssues?: number;
  teamId?: string;
  includeCompleted?: boolean;
  /** Sync filter overrides */
  filters?: SyncFilters;
}

export interface PlatformSyncResult {
  provider: string;
  filesWritten: number;
  errors: string[];
  duration: number;
}

interface LinearIssueNode {
  id: string;
  title: string;
  description: string | null;
  state: { name: string };
  assignee: { name: string } | null;
  labels: { nodes: Array<{ name: string }> };
  priority: number;
  priorityLabel: string;
  createdAt: string;
  updatedAt: string;
  url: string;
}

interface LinearProjectNode {
  id: string;
  name: string;
  description: string | null;
  state: string;
  progress: number;
  startDate: string | null;
  targetDate: string | null;
  updatedAt: string;
  lead: { name: string } | null;
  url: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

const LINEAR_API = 'https://api.linear.app/graphql';

function buildIssuesQuery(opts: LinearSyncOptions): string {
  const limit = opts.maxIssues ?? 50;
  const completedFilter = opts.includeCompleted
    ? ''
    : 'state: { type: { nin: ["completed", "canceled"] } }';
  const teamFilter = opts.teamId ? `team: { id: { eq: "${opts.teamId}" } }` : '';
  // Linear must do the search: a filter after the fetch only sees the newest issues
  const text = opts.filters?.query ? JSON.stringify(opts.filters.query) : '';
  const queryFilter = text
    ? `or: [{ title: { containsIgnoreCase: ${text} } }, { description: { containsIgnoreCase: ${text} } }]`
    : '';
  const filters = [teamFilter, completedFilter, queryFilter].filter(Boolean).join(', ');
  const filterArg = filters ? `, filter: { ${filters} }` : '';

  return `query { issues(first: ${limit}, orderBy: updatedAt${filterArg}) {
    nodes { id title description state { name } assignee { name }
      labels { nodes { name } } priority priorityLabel createdAt updatedAt url }
  } }`;
}

const PROJECTS_QUERY = `query { projects(first: 20, filter: { state: { eq: "started" } }) {
  nodes { id name description state progress startDate targetDate updatedAt lead { name } url }
} }`;

async function gql<T>(token: string, query: string): Promise<GraphQLResponse<T>> {
  const res = await fetch(LINEAR_API, {
    method: 'POST',
    // Linear takes a personal API key as it is; only OAuth tokens get the Bearer prefix
    headers: { 'Content-Type': 'application/json', Authorization: token.startsWith('lin_api_') ? token : `Bearer ${token}` },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`Linear API ${res.status}: ${res.statusText}`);
  return res.json() as Promise<GraphQLResponse<T>>;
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

function issueToMarkdown(issue: LinearIssueNode): string {
  const labels = issue.labels.nodes.map((l) => l.name);
  const assignee = issue.assignee?.name ?? 'unassigned';
  const frontmatter = fm({
    addedBy: 'connector', source: 'linear', type: 'issue',
    state: issue.state.name, priority: issue.priorityLabel, assignee,
    labels, linearId: issue.id, url: issue.url,
    createdAt: issue.createdAt, updatedAt: issue.updatedAt,
  });
  const meta = `**State:** ${issue.state.name} | **Priority:** ${issue.priorityLabel} | **Assignee:** ${assignee}`;
  const labelLine = labels.length > 0 ? `**Labels:** ${labels.join(', ')}\n\n` : '';
  const desc = issue.description ?? '*No description*';
  return `${frontmatter}\n\n# ${issue.title}\n\n${meta}\n\n${labelLine}${desc}\n\n---\n[View in Linear](${issue.url})\n`;
}

function projectToMarkdown(project: LinearProjectNode): string {
  const pct = Math.round(project.progress * 100);
  const lead = project.lead?.name ?? 'unassigned';
  const frontmatter = fm({
    addedBy: 'connector', source: 'linear', type: 'project',
    state: project.state, progress: pct, lead, linearId: project.id, url: project.url,
  });
  const meta = `**Progress:** ${pct}% | **Lead:** ${lead}`;
  const timeline = project.startDate || project.targetDate
    ? `\n**Timeline:** ${project.startDate ?? '?'} → ${project.targetDate ?? '?'}\n`
    : '';
  const desc = project.description ?? '*No description*';
  return `${frontmatter}\n\n# ${project.name}\n\n${meta}${timeline}\n${desc}\n\n---\n[View in Linear](${project.url})\n`;
}

function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Started projects that pass the filters, up to what maxItems leaves after the issues */
async function fetchProjects(options: LinearSyncOptions, issueCount: number): Promise<{ projects: LinearProjectNode[]; projectErrors: string[] }> {
  const filters = options.filters ?? {};
  const room = filters.maxItems ? Math.max(0, filters.maxItems - issueCount) : Infinity;
  if (room === 0) return { projects: [], projectErrors: [] };

  const res = await gql<{ projects: { nodes: LinearProjectNode[] } }>(options.token, PROJECTS_QUERY);
  const q = (filters.query ?? '').toLowerCase();
  const projects = (res.data?.projects.nodes ?? [])
    .filter((p) => isAfterSince(p.updatedAt, filters.since))
    .filter((p) => `${p.name} ${p.description ?? ''}`.toLowerCase().includes(q))
    .slice(0, room);
  return { projects, projectErrors: (res.errors ?? []).map((e) => `Projects: ${e.message}`) };
}

/** Preview what Linear data would be synced with the given filters */
export async function previewLinear(options: LinearSyncOptions): Promise<SyncPreviewResult> {
  const errors: string[] = [];
  const filters = options.filters ?? {};
  const queryOpts = { ...options };
  if (filters.maxItems) queryOpts.maxIssues = filters.maxItems;

  try {
    const res = await gql<{ issues: { nodes: LinearIssueNode[] } }>(options.token, buildIssuesQuery(queryOpts));
    if (res.errors?.length) errors.push(...res.errors.map((e) => `Issues: ${e.message}`));

    let issues = res.data?.issues.nodes ?? [];
    if (filters.since) {
      issues = issues.filter((i) => isAfterSince(i.updatedAt, filters.since));
    }
    if (filters.query) {
      const q = filters.query.toLowerCase();
      issues = issues.filter((i) => `${i.title} ${i.description ?? ''}`.toLowerCase().includes(q));
    }

    const items: PreviewItem[] = issues.map((issue) => ({
      id: issue.id,
      title: issue.title,
      date: issue.updatedAt,
      type: 'issue',
      sizeEstimate: (issue.description?.length ?? 0) + 500,
      meta: {
        state: issue.state.name,
        priority: issue.priorityLabel,
        assignee: issue.assignee?.name ?? 'unassigned',
      },
    }));

    try {
      const { projects, projectErrors } = await fetchProjects(options, items.length);
      errors.push(...projectErrors);
      for (const project of projects) {
        items.push({
          id: project.id,
          title: project.name,
          date: project.updatedAt,
          type: 'project',
          sizeEstimate: (project.description?.length ?? 0) + 500,
          meta: { state: project.state, lead: project.lead?.name ?? 'unassigned' },
        });
      }
    } catch (err: unknown) {
      errors.push(`Projects fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    const totalChars = items.reduce((sum, i) => sum + i.sizeEstimate, 0);
    const tokens = estimateTokens(totalChars, items.length);

    return {
      provider: 'linear',
      totalItems: items.length,
      items,
      estimatedTokens: tokens,
      costEstimate: formatCostEstimate(tokens),
      errors,
    };
  } catch (err: unknown) {
    errors.push(`Preview failed: ${err instanceof Error ? err.message : String(err)}`);
    return { provider: 'linear', totalItems: 0, items: [], estimatedTokens: 0, costEstimate: '0 tokens', errors };
  }
}

export async function syncLinear(options: LinearSyncOptions): Promise<PlatformSyncResult> {
  const start = Date.now();
  const errors: string[] = [];
  let filesWritten = 0;
  const filters = options.filters ?? {};

  // Preview mode
  if (filters.preview) {
    const preview = await previewLinear(options);
    return { provider: 'linear', filesWritten: 0, errors: preview.errors, duration: Date.now() - start };
  }

  if (filters.maxItems) options.maxIssues = filters.maxItems;

  const date = new Date().toISOString().slice(0, 10);
  const outDir = join(options.vaultRoot, 'raw', date);
  ensureDir(outDir);

  // Sync issues
  try {
    const res = await gql<{ issues: { nodes: LinearIssueNode[] } }>(options.token, buildIssuesQuery(options));
    if (res.errors?.length) errors.push(...res.errors.map((e) => `Issues: ${e.message}`));
    let issues = res.data?.issues.nodes ?? [];
    if (filters.since) {
      issues = issues.filter((i) => isAfterSince(i.updatedAt, filters.since));
    }
    if (filters.query) {
      const q = filters.query.toLowerCase();
      issues = issues.filter((i) => `${i.title} ${i.description ?? ''}`.toLowerCase().includes(q));
    }
    for (const issue of issues) {
      writeFileSync(join(outDir, `linear-issue-${slugify(issue.title)}-${issue.id}.md`), issueToMarkdown(issue), 'utf-8');
      filesWritten++;
    }
  } catch (err: unknown) {
    errors.push(`Issues fetch failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Sync projects
  try {
    const { projects, projectErrors } = await fetchProjects(options, filesWritten);
    errors.push(...projectErrors);
    for (const project of projects) {
      writeFileSync(join(outDir, `linear-project-${slugify(project.name)}-${project.id}.md`), projectToMarkdown(project), 'utf-8');
      filesWritten++;
    }
  } catch (err: unknown) {
    errors.push(`Projects fetch failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { provider: 'linear', filesWritten, errors, duration: Date.now() - start };
}
