import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipelineEvents } from '../src/core/pipeline-events.js';

describe('initPersistence called again', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-pipeline-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the run in progress and the traces of finished runs', () => {
    pipelineEvents.initPersistence(root);
    const finished = pipelineEvents.startRun('first.md');
    pipelineEvents.setLLMTrace({ systemPrompt: 'system', userPrompt: 'user', response: 'answer' });
    pipelineEvents.completeRun({ pagesCreated: 1, linksAdded: 0, title: 'first' });
    const inProgress = pipelineEvents.startRun('second.md');

    pipelineEvents.initPersistence(root);
    pipelineEvents.completeRun({ pagesCreated: 2, linksAdded: 0, title: 'second' });

    const runs = pipelineEvents.getRecentRuns();
    expect(runs.find((r) => r.id === inProgress)?.result?.title).toBe('second');
    expect(runs.find((r) => r.id === finished)?.llmTrace?.response).toBe('answer');
  });
});
