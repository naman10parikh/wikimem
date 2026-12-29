import { utimesSync, readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename, extname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import type { LLMProvider, LLMResponse } from '../providers/types.js';
import type { VaultConfig } from './vault.js';
import { parsePage, readWikiPage, writeWikiPage, writeWikiPageVersioned, listWikiPages, pageFileName, slugify } from './vault.js';
import { updateIndex } from './index-manager.js';
import { appendLog } from './log-manager.js';
import { getPrompt } from './pipeline-prompts.js';
import { processText } from '../processors/text.js';
import { processUrl } from '../processors/url.js';
import { isImageFile, processImage } from '../processors/image.js';
import { isAudioFile, processAudio } from '../processors/audio.js';
import { isVideoFile, processVideo } from '../processors/video.js';
import { isPdfFile, processPdf } from '../processors/pdf.js';
import { processDocx } from '../processors/docx.js';
import { processXlsx } from '../processors/xlsx.js';
import { processPptx } from '../processors/pptx.js';
import { isCsvFile, processCsv } from '../processors/csv.js';
import { embedPage } from '../search/semantic.js';
import type { EmbeddingProvider } from '../providers/embeddings.js';

export interface IngestResult {
  title: string;
  pagesUpdated: number;
  linksAdded: number;
  rawPath: string;
  rejected?: boolean;
  rejectionReason?: string;
}

export interface IngestOptions {
  verbose: boolean;
  force?: boolean;
  tags?: string[];
  category?: string;
  metadata?: Record<string, string>;
  embeddingProvider?: EmbeddingProvider;
  addedBy?: 'human' | 'agent' | 'webhook' | 'observer';
}

export async function ingestSource(
  source: string,
  config: VaultConfig,
  provider: LLMProvider,
  options: IngestOptions,
): Promise<IngestResult> {
  const { pipelineEvents } = await import('./pipeline-events.js');
  pipelineEvents.startRun(source);
  pipelineEvents.inFlight.add(source);

  try {
    return await _ingestSourceInner(source, config, provider, options, pipelineEvents);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pipelineEvents.errorRun(msg);
    throw err;
  } finally {
    pipelineEvents.inFlight.delete(source);
  }
}

async function _ingestSourceInner(
  source: string,
  config: VaultConfig,
  provider: LLMProvider,
  options: IngestOptions,
  pipelineEvents: Awaited<typeof import('./pipeline-events.js')>['pipelineEvents'],
): Promise<IngestResult> {
  pipelineEvents.emitStep('detect', 'running', `Detecting type of ${basename(source)}`);

  if (options.category && leavesWiki(options.category)) {
    throw new Error(`Category must be a folder inside wiki/: ${options.category}`);
  }

  const isUrl = source.startsWith('http://') || source.startsWith('https://');
  const now = new Date().toISOString().split('T')[0] ?? '';
  const { loadConfig } = await import('./config.js');
  const userConfig = loadConfig(config.configPath);

  // Step 1: Get content as markdown
  let content: string;
  let title: string;
  let rawPath: string;

  let needsCopyToRaw = false;

  pipelineEvents.emitStep('detect', 'done', isUrl ? 'URL source' : `File: ${extname(source) || 'unknown'}`);
  pipelineEvents.emitStep('extract', 'running', 'Extracting content...');

  if (isUrl) {
    const urlResult = await processUrl(source);
    content = urlResult.content;
    title = urlResult.title;
    // Will save to raw/ after dedup check
    const dateDir = join(config.rawDir, now);
    mkdirSync(dateDir, { recursive: true });
    // A title with no letters or digits has an empty slug, which would name a hidden file ".md"
    rawPath = join(dateDir, `${slugify(title) || slugify(new URL(source).hostname)}.md`);
    needsCopyToRaw = true;
  } else {
    if (!existsSync(source)) {
      throw new Error(`File not found: ${source}`);
    }
    const ext = extname(source).toLowerCase();
    rawPath = resolve(source); // Pages cite this path, so it must not depend on the current folder

    // Determine raw path but don't copy yet (dedup check first)
    // Compare full paths: `raw/note.md` typed inside the vault is already in raw/, and `raw-old/` is not
    if (!rawPath.startsWith(resolve(config.rawDir) + sep)) {
      const dateDir = join(config.rawDir, now);
      mkdirSync(dateDir, { recursive: true });
      rawPath = join(dateDir, basename(source));
      // Another source with this name may be saved already: never write over it
      for (let n = 2; existsSync(rawPath) && !readFileSync(rawPath).equals(readFileSync(source)); n++) {
        rawPath = join(dateDir, `${basename(source, extname(source))}-${n}${extname(source)}`);
      }
      needsCopyToRaw = true;
    }

    // A vault on Ollama stays on this computer: no picture or sound of it goes to a cloud API, also when it names a cloud
    // provider to fall back on. Sound stays here for any vault whose owner switched the local Whisper on
    const local = /^(chain:)?ollama\b/.test(provider.name);
    const { audio } = userConfig.processing ?? {};
    const localSound = local || Boolean(audio?.enabled && /^whisper$/i.test(String(audio.provider)));

    // Process based on file type — supports every major format
    if (isImageFile(source)) {
      const result = await processImage(source, local);
      content = result.markdown;
      title = result.title;
    } else if (isAudioFile(source)) {
      const result = await processAudio(source, localSound);
      content = result.markdown;
      title = result.title;
    } else if (isVideoFile(source)) {
      const result = await processVideo(source, localSound);
      content = result.markdown;
      title = result.title;
    } else if (isPdfFile(source)) {
      const result = await processPdf(source);
      content = result.markdown;
      title = result.title;
    } else {
      // Text-based formats: .md, .txt, .csv, .json, .yaml, .xml, .html,
      // Office formats: .docx, .xlsx, .pptx (full extraction)
      switch (ext) {
        case '.docx':
        case '.doc': {
          const docResult = await processDocx(source);
          content = docResult.markdown;
          title = docResult.title;
          break;
        }
        case '.xlsx':
        case '.xls': {
          const xlsResult = await processXlsx(source);
          content = xlsResult.markdown;
          title = xlsResult.title;
          break;
        }
        case '.pptx':
        case '.ppt': {
          const pptResult = await processPptx(source);
          content = pptResult.markdown;
          title = pptResult.title;
          break;
        }
        case '.csv':
        case '.tsv': {
          const csvResult = await processCsv(source);
          content = csvResult.markdown;
          title = csvResult.title;
          break;
        }
        case '.json':
          content = `# ${basename(source, ext)}\n\n\`\`\`json\n${readFileSync(source, 'utf-8').substring(0, 20000)}\n\`\`\``;
          title = basename(source, ext);
          break;
        case '.html':
        case '.htm': {
          const html = readFileSync(source, 'utf-8');
          const htmlTitle = html.match(/<title>(.*?)<\/title>/i)?.[1];
          // Remove script/style blocks, decode entities, strip tags
          let cleaned = html;
          cleaned = cleaned.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '');
          cleaned = cleaned.replace(/<\/?(br|p|div|li|h[1-6]|tr|blockquote)[^>]*>/gi, '\n');
          cleaned = cleaned.replace(/<[^>]+>/g, '');
          cleaned = cleaned.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
          cleaned = cleaned.replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(parseInt(dec, 10)));
          cleaned = cleaned.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
          cleaned = cleaned.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
          content = cleaned.substring(0, 20000);
          title = htmlTitle ?? basename(source, ext);
          break;
        }
        default:
          content = readFileSync(source, 'utf-8');
          title = basename(source, ext);
      }
    }
  }

  // raw/ is immutable: a different source with the same name gets its own file
  if (needsCopyToRaw) {
    rawPath = freeRawPath(rawPath, (existing) =>
      isUrl
        ? readFileSync(existing, 'utf-8') === content
        : statSync(existing).size === statSync(source).size && readFileSync(existing).equals(readFileSync(source)),
    );
  }

  pipelineEvents.emitStep('extract', 'done', `Extracted: "${title}"`);
  pipelineEvents.emitStep('dedup', 'running', 'Checking for duplicates...');

  // Step 2: Semantic dedup check (unless --force)
  if (!options.force) {
    const existingPages = listWikiPages(config.wikiDir);
    // Only skip self-match when source is already in raw/ (not being copied)
    const skipSelf = needsCopyToRaw ? undefined : rawPath;
    // An image, audio or video file may have been taken in without a key, as a placeholder: let it be ingested again
    const isMedia = isImageFile(source) || isAudioFile(source) || isVideoFile(source);
    const originalFile = isUrl || isMedia ? undefined : source;
    const isDuplicate = await checkDuplicate(content, existingPages, provider, config.rawDir, skipSelf, originalFile);
    if (isDuplicate.duplicate) {
      // The same source ingested again: the file at rawPath is the accepted copy, not a rejected one
      const acceptedBefore = needsCopyToRaw && existsSync(rawPath) && !wasRejected(rawPath);
      // Copy to raw/ so we can write meta alongside it
      if (needsCopyToRaw) {
        if (isUrl) {
          writeFileSync(rawPath, content, 'utf-8');
        } else {
          copyFileSync(source, rawPath);
        }
      }
      // Mark in raw/ frontmatter but don't add to wiki
      const rejectionMeta = {
        title,
        rejected: true,
        rejection_reason: isDuplicate.reason,
        ...(acceptedBefore ? { accepted_before: true } : {}),
        similar_to: isDuplicate.similarPage,
        similarity_score: isDuplicate.score,
        source: rawPath,
        date: now,
      };
      // Write rejection metadata alongside the raw file
      writeFileSync(
        rawPath + '.meta.json',
        JSON.stringify(rejectionMeta, null, 2),
        'utf-8',
      );
      pipelineEvents.emitStep('dedup', 'done', `Duplicate: ${isDuplicate.reason}`);
      pipelineEvents.errorRun(`Rejected: ${isDuplicate.reason}`);
      return {
        title,
        pagesUpdated: 0,
        linksAdded: 0,
        rawPath,
        rejected: true,
        rejectionReason: isDuplicate.reason,
      };
    }
  }

  pipelineEvents.emitStep('dedup', options.force ? 'skipped' : 'done', options.force ? 'Skipped (--force)' : 'No duplicates found');
  pipelineEvents.emitStep('llm-compile', 'running', 'Asking LLM to analyze and generate wiki pages...');

  // Step 3: Ask LLM to process and integrate into wiki
  const schema = existsSync(config.schemaPath)
    ? readFileSync(config.schemaPath, 'utf-8')
    : '';

  const indexContent = existsSync(config.indexPath)
    ? readFileSync(config.indexPath, 'utf-8')
    : '';

  // Load prompt overrides from config.yaml (UXO-077)
  const promptOverrides = userConfig.pipeline?.prompts ?? {};

  const prompt = buildIngestPrompt(content, title, schema, indexContent, getPrompt('llm-compile-user', promptOverrides));

  // Detect source type and enhance system prompt accordingly
  const { detectSourceType, getSourceTypePrompt } = await import('../templates/source-types.js');
  const ext = extname(source).toLowerCase();
  const mimeGuess = ext === '.pdf' ? 'application/pdf' : ext === '.mp3' || ext === '.wav' ? 'audio/' : ext === '.mp4' ? 'video/' : ext === '.html' ? 'text/html' : undefined;
  const detectedType = detectSourceType(content, title, mimeGuess);
  const sourceTypeAddition = getSourceTypePrompt(detectedType);

  const systemPromptBase = getPrompt('llm-compile-system', promptOverrides);
  const systemPrompt = `${systemPromptBase}${sourceTypeAddition}`;

  const llmStart = Date.now();

  const response = await provider.chat([
    { role: 'user', content: prompt },
  ], {
    systemPrompt,
    maxTokens: 8192,
  });

  const llmDuration = Date.now() - llmStart;

  pipelineEvents.setLLMTrace({
    systemPrompt,
    userPrompt: prompt.substring(0, 2000) + (prompt.length > 2000 ? '\n...(truncated)' : ''),
    response: response.content.substring(0, 3000) + (response.content.length > 3000 ? '\n...(truncated)' : ''),
    durationMs: llmDuration,
  });

  // Nothing to write: fail before the copy to raw/, so a retry is not taken for a duplicate
  if (!response.content.trim()) {
    throw new Error('The LLM returned an empty reply, so no page was written. Try again.');
  }

  pipelineEvents.emitStep('copy-raw', 'running', 'Copying to raw/...');
  const pickedAt = new Date();

  // Step 3.5: Pick the name in raw/ now, because the pages cite it. The copy itself is made after the pages
  // are written: a copy left by a failed run would make the retry look like a duplicate.
  if (needsCopyToRaw) {
    // Another ingest may have taken the name while the LLM was answering: never write over it
    const suffix = extname(rawPath);
    const stem = rawPath.slice(0, rawPath.length - suffix.length);
    const holdsSource = (): boolean =>
      readFileSync(rawPath).equals(isUrl ? Buffer.from(content, 'utf-8') : readFileSync(source));
    for (let n = 2; existsSync(rawPath) && !holdsSource(); n++) {
      rawPath = `${stem}-${n}${suffix}`;
    }
  }

  pipelineEvents.emitStep('write-pages', 'running', 'Writing wiki pages...');

  // Step 4: Parse LLM response into wiki pages
  const pages = parseLLMPages(response.content);
  for (const page of pages) {
    // Name the fallback page after its source, or the next one would replace it
    if (page.title === UNTITLED_SOURCE) page.title = `${UNTITLED_SOURCE} (${title})`;
  }
  let pagesUpdated = 0;
  let linksAdded = 0;

  // Generate a session ID for multi-session reasoning (COMP-MP-005)
  const sessionId = `ingest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  for (const page of pages) {
    // User-supplied category overrides LLM-detected category
    const pageCategory = options.category ?? page.category;
    const pagePath = join(config.wikiDir, pageCategory, pageFileName(page.title));
    const dir = join(pagePath, '..');
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    // Merge user-supplied tags with LLM-detected tags (dedup)
    const mergedTags = [...new Set([...page.tags, ...(options.tags ?? [])])];

    // Compute initial confidence score (0-100)
    const confidence = computeConfidence(page, rawPath, response.model ?? 'unknown');

    const frontmatterData: Record<string, unknown> = {
      ...page.details,
      title: page.title,
      type: pageCategory,
      created: now,
      updated: now,
      tags: mergedTags,
      sources: [rawPath],
      summary: page.summary,
      ...(page.tldr ? { tldr: page.tldr } : {}),
      added_by: options.addedBy ?? 'human',
      confidence,
      validation_status: 'unreviewed',
    };

    // Merge any custom metadata from --interactive or future extensions
    if (options.metadata) {
      for (const [key, value] of Object.entries(options.metadata)) {
        frontmatterData[key] = value;
      }
    }

    // Use versioned write: adds learned_at, fact_version, ingest_session,
    // and archives previous content if page already exists (COMP-MP-002)
    writeWikiPageVersioned(pagePath, page.content, frontmatterData, config.root, {
      source: rawPath,
      actor: options.addedBy ?? 'human',
      sessionId,
    });

    pagesUpdated++;
    linksAdded += (page.content.match(/\[\[[^\]]+\]\]/g) ?? []).length;
  }

  if (needsCopyToRaw) {
    if (isUrl) {
      writeFileSync(rawPath, content, 'utf-8');
    } else {
      copyFileSync(source, rawPath);
    }
    // Dated before its pages: a watcher takes a newer raw file for a new version, and would pay for it again
    utimesSync(rawPath, pickedAt, pickedAt);
  }

  pipelineEvents.emitStep('copy-raw', needsCopyToRaw ? 'done' : 'skipped', needsCopyToRaw ? `Saved to raw/${now}/` : 'Already in raw/');
  pipelineEvents.emitStep('write-pages', 'done', `${pagesUpdated} pages written, ${linksAdded} links`);
  pipelineEvents.emitStep('embed', options.embeddingProvider ? 'running' : 'skipped', options.embeddingProvider ? 'Generating embeddings...' : 'No embedding provider');

  // Step 5: Generate embeddings for new pages (if provider configured)
  if (options.embeddingProvider) {
    for (const page of pages) {
      const pageCategory = options.category ?? page.category;
      const pagePath = join(config.wikiDir, pageCategory, pageFileName(page.title));
      try {
        await embedPage(pagePath, page.content, options.embeddingProvider);
      } catch {
        // Embedding failure is non-fatal — page is still ingested
      }
    }
  }

  if (options.embeddingProvider) pipelineEvents.emitStep('embed', 'done', 'Embeddings generated');
  pipelineEvents.emitStep('update-index', 'running', 'Updating index and log...');

  // Step 6: Update index.md and log.md
  await updateIndex(config, pages);
  appendLog(config.logPath, `ingest | ${title}`, `Processed ${source}. Created/updated ${pagesUpdated} pages.`);

  pipelineEvents.emitStep('update-index', 'done', 'Index and log updated');
  pipelineEvents.emitStep('git-commit', 'running', 'Auto-committing to git...');

  // Step 7: Auto-commit to git if vault is a git repo
  try {
    const { autoCommit } = await import('./git.js');
    const result = await autoCommit(
      config.root,
      'ingest',
      `add ${pagesUpdated} pages from ${basename(source)}`,
      `Source: ${source}\nPages: ${pagesUpdated}\nLinks: ${linksAdded}`,
    );
    pipelineEvents.emitStep('git-commit', result ? 'done' : 'skipped', result ? `Committed: ${result.hash.substring(0, 7)}` : 'Not a git repo');
  } catch {
    pipelineEvents.emitStep('git-commit', 'skipped', 'Git not available');
  }

  const pagesCreatedList = pages.filter(p => p.category === 'sources' || p.category === 'concepts' || p.category === 'syntheses').map(p => p.title);
  const entitiesFound = pages.filter(p => p.category === 'entities').map(p => p.title);
  const conceptsFound = pages.filter(p => p.category === 'concepts').map(p => p.title);

  pipelineEvents.setSummary({
    whatHappened: `Ingested "${title}" and generated ${pagesUpdated} wiki pages with ${linksAdded} cross-references.`,
    pagesCreated: pagesCreatedList,
    pagesUpdated: [],
    entitiesFound,
    conceptsFound,
    linksCreated: linksAdded,
    decisionsExplained: `The AI analyzed the source document, identified ${entitiesFound.length} entities and ${conceptsFound.length} concepts, then created structured wiki pages with cross-references to existing knowledge.`,
  });

  // Step 8: Record history snapshot for time-lapse
  try {
    const { recordSnapshot } = await import('./history.js');
    recordSnapshot(config, 'ingest', `Ingested "${title}": ${pagesUpdated} pages, ${linksAdded} links`);
  } catch {
    // History recording is optional
  }

  pipelineEvents.completeRun({ pagesCreated: pagesUpdated, linksAdded, title });

  return { title, pagesUpdated, linksAdded, rawPath };
}

/** The wanted raw/ path, or the first numbered one that is free or already holds the same source */
function freeRawPath(wanted: string, isSame: (existing: string) => boolean): string {
  const holdsSame = (path: string): boolean => {
    try {
      return isSame(path);
    } catch {
      return false; // Unreadable, so never write over it
    }
  };
  const ext = extname(wanted);
  const stem = wanted.slice(0, wanted.length - ext.length);
  let path = wanted;
  for (let n = 2; existsSync(path) && !holdsSame(path); n++) {
    path = `${stem}-${n}${ext}`;
  }
  return path;
}

interface DuplicateCheck {
  duplicate: boolean;
  reason: string;
  similarPage?: string;
  score?: number;
}

/** Jaccard similarity of the word sets of two texts, from 0 to 1 */
function wordOverlap(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/));
  const wordsB = new Set(b.toLowerCase().split(/\s+/));
  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return union.size > 0 ? intersection.size / union.size : 0;
}

async function checkDuplicate(
  content: string,
  existingPages: string[],
  _provider: LLMProvider,
  rawDir?: string,
  currentRawPath?: string,
  sourcePath?: string,
): Promise<DuplicateCheck> {
  // Check 1: Exact content hash match against existing raw sources
  if (rawDir && existsSync(rawDir)) {
    const newHash = createHash('sha256').update(content).digest('hex');
    const existingHash = findExistingRawHash(rawDir, newHash, content, currentRawPath, sourcePath);
    if (existingHash) {
      return {
        duplicate: true,
        reason: `Exact duplicate of previously ingested source "${existingHash}"`,
        similarPage: existingHash,
        score: 1.0,
      };
    }
  }

  if (existingPages.length === 0) {
    return { duplicate: false, reason: '' };
  }

  // Check 2: Jaccard similarity against wiki pages
  const contentSnippet = content.substring(0, 500);

  for (const pagePath of existingPages.slice(0, 20)) {
    try {
      const page = readWikiPage(pagePath);
      const pageSnippet = page.content.substring(0, 500);

      // A matching opening is not enough: the text further down may be new, so compare the whole texts too
      const opening = wordOverlap(contentSnippet, pageSnippet);
      const similarity = opening > 0.7 ? wordOverlap(content, page.content) : opening;

      if (similarity > 0.7) {
        return {
          duplicate: true,
          reason: `High word overlap (${Math.round(similarity * 100)}%) with existing page "${page.title}"`,
          similarPage: pagePath,
          score: similarity,
        };
      }
    } catch {
      // Skip unreadable pages
    }
  }

  return { duplicate: false, reason: '' };
}

/** True when a raw file was turned away, and was not accepted on an earlier run */
function wasRejected(rawFile: string): boolean {
  try {
    const meta = JSON.parse(readFileSync(rawFile + '.meta.json', 'utf-8')) as Record<string, unknown>;
    return meta['rejected'] === true && meta['accepted_before'] !== true;
  } catch {
    return false; // No metadata, or unreadable
  }
}

/** Walk raw/ and compare content to detect exact duplicate sources */
function findExistingRawHash(
  rawDir: string,
  _newHash: string,
  newContent: string,
  skipPath?: string,
  sourcePath?: string,
): string | undefined {
  const newNorm = newContent.trim();
  const skipResolved = skipPath ? resolve(skipPath) : undefined;
  try {
    const entries = readdirSync(rawDir);
    for (const entry of entries) {
      const full = join(rawDir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        const result = findExistingRawHash(full, _newHash, newContent, skipPath, sourcePath);
        if (result) return result;
      } else if (!entry.endsWith('.meta.json') && !entry.startsWith('.')) {
        // Skip the file we're currently ingesting
        if (skipResolved && resolve(full) === skipResolved) continue;
        // A raw file that was itself turned away never reached the wiki, so it cannot rule this one out
        if (skipResolved && wasRejected(full)) continue;
        try {
          // raw/ holds the file as it came, while newContent is converted text for most formats
          if (sourcePath && stat.size === statSync(sourcePath).size && readFileSync(full).equals(readFileSync(sourcePath))) {
            return basename(full);
          }
          const existing = readFileSync(full, 'utf-8').trim();
          if (existing === newNorm) return basename(full);
        } catch {
          // Binary file or read error — skip
        }
      }
    }
  } catch {
    // Dir read error
  }
  return undefined;
}

/**
 * Compute an initial confidence score (0-100) for an auto-generated page.
 * Factors: source file type, content length, wikilink density, model tier, summary presence.
 */
function computeConfidence(
  page: ParsedPage,
  rawPath: string,
  model: string,
): number {
  let score = 50; // baseline

  // Source quality: structured formats score higher
  const ext = rawPath.split('.').pop()?.toLowerCase() ?? '';
  const structuredExts = ['json', 'yaml', 'yml', 'csv', 'xlsx', 'tsv'];
  const richExts = ['md', 'html', 'htm', 'tex'];
  if (structuredExts.includes(ext)) score += 10;
  else if (richExts.includes(ext)) score += 8;
  else if (ext === 'pdf') score += 5;
  else if (['txt', 'log'].includes(ext)) score += 2;

  // Content density: longer, more detailed content = higher confidence
  const wordCount = (page.content || '').split(/\s+/).filter(Boolean).length;
  if (wordCount > 300) score += 10;
  else if (wordCount > 100) score += 5;
  else if (wordCount < 30) score -= 10;

  // Wikilink density: more cross-references = better integration
  const linkCount = (page.content.match(/\[\[[^\]]+\]\]/g) ?? []).length;
  if (linkCount >= 5) score += 8;
  else if (linkCount >= 2) score += 4;
  else if (linkCount === 0) score -= 5;

  // Summary present
  if (page.summary && page.summary.trim().length > 20) score += 5;

  // Model tier bonus
  const modelLower = model.toLowerCase();
  if (modelLower.includes('opus') || modelLower.includes('gpt-4') || modelLower.includes('sonnet')) score += 7;
  else if (modelLower.includes('haiku') || modelLower.includes('gpt-3') || modelLower.includes('mini')) score -= 3;

  return Math.max(0, Math.min(100, score));
}

function buildIngestPrompt(
  content: string,
  title: string,
  schema: string,
  indexContent: string,
  userInstructions: string,
): string {
  return `# Task: Ingest Source Document

## Schema (AGENTS.md)
${schema}

## Current Wiki Index
${indexContent}

## Source Document: "${title}"
${content.substring(0, 12000)}

## Instructions

${userInstructions}`;
}

/** Title of the page made when the LLM answer has no page blocks */
const UNTITLED_SOURCE = 'Untitled Source';

interface ParsedPage {
  title: string;
  category: string;
  tags: string[];
  summary: string;
  tldr: string;
  /** Front matter that the answer wrote itself */
  details?: Record<string, unknown>;
  content: string;
}

/** Where a page block ends: the first bare fence that does not close a ```lang code block inside the page */
function findPageEnd(block: string): number {
  let inCode = false;
  for (const fence of block.matchAll(/```[ \t]*([^\s`]*)/g)) {
    if (inCode) inCode = false;
    else if (fence[1]) inCode = true;
    else return fence.index;
  }
  return block.length;
}

/** True when a category would put its page outside wiki/ */
function leavesWiki(category: string): boolean {
  return category.split(/[\\/]/).some((part) => part.trim() === '..');
}

function parseLLMPages(response: string): ParsedPage[] {
  const pages: ParsedPage[] = [];
  const pageBlocks = response.split('```page').slice(1);

  for (const block of pageBlocks) {
    const pageContent = block.substring(0, findPageEnd(block));

    const lines = pageContent.trim().split('\n');
    const titleLine = lines.find((l) => l.startsWith('TITLE:'));
    const categoryLine = lines.find((l) => l.startsWith('CATEGORY:'));
    const tagsLine = lines.find((l) => l.startsWith('TAGS:'));
    const summaryLine = lines.find((l) => l.startsWith('SUMMARY:'));
    const tldrLine = lines.find((l) => l.startsWith('TLDR:'));

    const separatorIdx = lines.findIndex((l) => l.trim() === '---');
    const content = separatorIdx >= 0 ? lines.slice(separatorIdx + 1).join('\n').trim() : '';

    if (titleLine && categoryLine) {
      const category = categoryLine.replace('CATEGORY:', '').trim();
      pages.push({
        title: titleLine.replace('TITLE:', '').trim(),
        category: leavesWiki(category) ? 'sources' : category, // The answer can carry text from an untrusted source
        tags: (tagsLine?.replace('TAGS:', '').trim() ?? '').split(',').map((t) => t.trim()).filter(Boolean),
        summary: summaryLine?.replace('SUMMARY:', '').trim() ?? '',
        tldr: tldrLine?.replace('TLDR:', '').trim() ?? '',
        content,
      });
    }
  }

  // If no structured pages found, create a single source page
  if (pages.length === 0 && response.trim().length > 0) {
    let own: ReturnType<typeof parsePage> = { data: {}, content: response };
    try { own = parsePage(response); } catch { /* broken front matter stays in the text */ }
    pages.push({
      title: UNTITLED_SOURCE,
      category: 'sources',
      tags: [],
      summary: 'Auto-generated source page',
      tldr: '',
      details: own.data,
      content: own.content,
    });
  }

  return pages;
}

// --- Batch Ingest ---

export interface BatchIngestResult {
  ingested: number;
  skipped: number;
  duplicates: number;
  errors: number;
  results: Array<{ file: string; result?: IngestResult; error?: string }>;
}

/** Collect ingestable files from a directory */
export function collectFiles(dir: string, recursive: boolean): string[] {
  const files: string[] = [];
  const resolved = resolve(dir);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    return files;
  }

  const entries = readdirSync(resolved);
  for (const entry of entries) {
    // Skip hidden files and .meta.json files
    if (entry.startsWith('.') || entry.endsWith('.meta.json')) continue;
    const full = join(resolved, entry);
    const stat = statSync(full);
    if (stat.isDirectory() && recursive) {
      files.push(...collectFiles(full, true));
    } else if (stat.isFile()) {
      files.push(full);
    }
  }
  return files;
}

/** True only when both files can be read and differ: two folders may each hold a README.md */
function isDifferentFile(a: string, b: string): boolean {
  try {
    return !readFileSync(a).equals(readFileSync(b));
  } catch {
    return false; // The logged source is gone or is a URL, so the name is all there is to go on
  }
}

/** Check if a file was already ingested by reading log.md */
export function isAlreadyIngested(logPath: string, filePath: string): boolean {
  if (!existsSync(logPath)) return false;
  const log = readFileSync(logPath, 'utf-8');
  const fileName = basename(filePath);
  // Compare whole names: "notes.md" is not "meeting-notes.md"
  let day = '';
  return log.split('\n').some((line) => {
    day = line.match(/^## \[(\d{4}-\d{2}-\d{2}) /)?.[1] ?? day;
    const source = line.match(/^Processed (.+)\. Created\/updated \d+ pages\.$/)?.[1];
    if (source === undefined || basename(source) !== fileName) return false;
    // The copy that ingest saved in raw/ stays done, even when its original was edited later
    const savedCopy = join(logPath, '..', '..', 'raw', day, fileName);
    return resolve(filePath) === resolve(savedCopy) || !isDifferentFile(source, filePath);
  });
}

// --- Duplicate Listing ---

export interface DuplicateEntry {
  file: string;
  title: string;
  reason: string;
  similarTo: string;
  score: number;
  date: string;
}

/** Scan raw/ for .meta.json files indicating rejected duplicates */
export function listDuplicates(rawDir: string): DuplicateEntry[] {
  const duplicates: DuplicateEntry[] = [];
  if (!existsSync(rawDir)) return duplicates;

  function walk(dir: string): void {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const full = join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        walk(full);
      } else if (entry.endsWith('.meta.json')) {
        try {
          const raw = readFileSync(full, 'utf-8');
          const meta = JSON.parse(raw) as Record<string, unknown>;
          if (meta['rejected'] === true) {
            duplicates.push({
              file: full.replace('.meta.json', ''),
              title: (meta['title'] as string) ?? basename(full, '.meta.json'),
              reason: (meta['rejection_reason'] as string) ?? 'Unknown',
              similarTo: (meta['similar_to'] as string) ?? 'Unknown',
              score: (meta['similarity_score'] as number) ?? 0,
              date: (meta['date'] as string) ?? '',
            });
          }
        } catch {
          // Skip malformed meta files
        }
      }
    }
  }

  walk(rawDir);
  return duplicates;
}
