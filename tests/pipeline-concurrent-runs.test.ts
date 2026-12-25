import { describe, it, expect } from 'vitest';
import { pipelineEvents } from '../src/core/pipeline-events.js';

async function ingest(source: string, ms: number): Promise<string> {
  await Promise.resolve();
  const id = pipelineEvents.startRun(source);
  await new Promise((resolve) => setTimeout(resolve, ms));
  pipelineEvents.emitStep('write-pages', 'done', source);
  pipelineEvents.completeRun({ pagesCreated: 1, linksAdded: 0, title: source });
  return id;
}

describe('pipeline runs at the same time', () => {
  it('keeps the steps and the result of each run apart', async () => {
    const both = Promise.all([ingest('a.md', 5), ingest('b.md', 40)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pipelineEvents.getCurrentRun()?.source).toBe('b.md');

    const ids = await both;
    const runs = ids.map((id) => pipelineEvents.getRecentRuns().find((r) => r.id === id));
    expect(runs.map((r) => r?.result?.title)).toEqual(['a.md', 'b.md']);
    expect(runs.map((r) => r?.events[0]?.detail)).toEqual(['a.md', 'b.md']);
    expect(pipelineEvents.getCurrentRun()).toBeNull();
  });
});
