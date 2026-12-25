import { readFileSync, writeFileSync, existsSync, mkdirSync, cpSync, renameSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { VaultConfig } from './vault.js';
import { listWikiPages } from './vault.js';

export interface HistoryEntry {
  id: string;
  timestamp: string;
  automation: 'ingest' | 'scrape' | 'improve' | 'manual' | 'restore';
  summary: string;
  filesChanged: string[];
  details?: string;
}

export interface HistoryLog {
  entries: HistoryEntry[];
}

function historyDir(config: VaultConfig): string {
  return join(config.root, '.wikimem', 'history');
}

function historyLogPath(config: VaultConfig): string {
  return join(historyDir(config), 'log.json');
}

function snapshotDir(config: VaultConfig, id: string): string {
  return join(historyDir(config), 'snapshots', id);
}

export function ensureHistory(config: VaultConfig): void {
  const dir = historyDir(config);
  mkdirSync(join(dir, 'snapshots'), { recursive: true });
  if (!existsSync(historyLogPath(config))) {
    writeFileSync(historyLogPath(config), JSON.stringify({ entries: [] }, null, 2), 'utf-8');
  }
}

export function readHistoryLog(config: VaultConfig): HistoryLog {
  ensureHistory(config);
  try {
    return JSON.parse(readFileSync(historyLogPath(config), 'utf-8')) as HistoryLog;
  } catch {
    return { entries: [] };
  }
}

function generateId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).substring(2, 6);
  return `${ts}-${rand}`;
}

export function recordSnapshot(
  config: VaultConfig,
  automation: HistoryEntry['automation'],
  summary: string,
  details?: string,
): HistoryEntry {
  ensureHistory(config);

  const id = generateId();
  const snapDir = snapshotDir(config, id);
  mkdirSync(snapDir, { recursive: true });

  const wikiPages = listWikiPages(config.wikiDir);
  const filesChanged: string[] = [];

  for (const pagePath of wikiPages) {
    const rel = relative(config.wikiDir, pagePath);
    const destPath = join(snapDir, rel);
    const destDir = join(destPath, '..');
    mkdirSync(destDir, { recursive: true });
    try {
      cpSync(pagePath, destPath);
      filesChanged.push(rel);
    } catch {
      // Skip unreadable files
    }
  }

  // Also snapshot index.md and log.md
  for (const special of [config.indexPath, config.logPath]) {
    if (existsSync(special)) {
      const rel = relative(config.root, special);
      const destPath = join(snapDir, rel);
      const destDir = join(destPath, '..');
      mkdirSync(destDir, { recursive: true });
      cpSync(special, destPath);
    }
  }

  const entry: HistoryEntry = {
    id,
    timestamp: new Date().toISOString(),
    automation,
    summary,
    filesChanged,
    details,
  };

  // A damaged log reads as empty: keep it under another name, never write over it
  const logPath = historyLogPath(config);
  try {
    JSON.parse(readFileSync(logPath, 'utf-8'));
  } catch {
    renameSync(logPath, `${logPath}.damaged-${id}`);
  }

  const log = readHistoryLog(config);
  log.entries.push(entry);
  // Write a new file and swap it in, so a stopped write cannot cut the log short
  const tmpPath = `${logPath}.${id}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(log, null, 2), 'utf-8');
  renameSync(tmpPath, logPath);

  return entry;
}

export function restoreSnapshot(config: VaultConfig, snapshotId: string): { restored: boolean; message: string } {
  const entry = readHistoryLog(config).entries.find((e) => e.id === snapshotId);
  const snapDir = snapshotDir(config, snapshotId);
  if (!entry || !existsSync(snapDir)) {
    return { restored: false, message: `Snapshot ${snapshotId} not found` };
  }

  // Check the whole snapshot before touching wiki/
  const missing = entry.filesChanged.filter((rel) => !existsSync(join(snapDir, rel)));
  if (missing.length > 0) {
    return {
      restored: false,
      message: `Snapshot ${snapshotId} is incomplete (${missing.length} page(s) missing). Nothing was changed.`,
    };
  }

  const backup = recordSnapshot(config, 'restore', `Pre-restore backup before restoring to ${snapshotId}`);

  // Remove only the pages the backup holds; other files in wiki/ (images, unreadable pages) stay
  for (const rel of backup.filesChanged) {
    rmSync(join(config.wikiDir, rel));
  }

  // Snapshot paths are relative to wiki/, so the pages go back there, not to the vault root
  for (const rel of entry.filesChanged) {
    const destPath = join(config.wikiDir, rel);
    mkdirSync(join(destPath, '..'), { recursive: true });
    cpSync(join(snapDir, rel), destPath);
  }

  recordSnapshot(config, 'restore', `Restored wiki to snapshot ${snapshotId}`);

  return { restored: true, message: `Wiki restored to snapshot ${snapshotId}` };
}

export function listSnapshots(config: VaultConfig): HistoryEntry[] {
  const log = readHistoryLog(config);
  return log.entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}
