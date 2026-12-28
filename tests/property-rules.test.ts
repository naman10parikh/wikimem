/** Rules that must hold for any input, each tried on 1,000 made-up ones. The seed is fixed, so a failure repeats. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { inspect, isDeepStrictEqual } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { pagesToImprove, readObserverReport, type ObserverOptions, type PageScore } from '../src/core/observer.js';
import { pageFileName } from '../src/core/vault.js';
import { parseGitHubWebhook, parseSlackWebhook, webhookFileName } from '../src/core/webhooks.js';
import { handleGetReport } from '../src/mcp-tools-extended.js';
import { maskConfigSecrets, restoreMasked } from '../src/web/server.js';

let seed = 0;
function random(): number { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
const upTo = <T>(most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make);
const PIECES = ['../', '..\\', '/', '%2e%2e%2f', '.', '\0', '\n', ' ', '-', '"', ': ', 'a', 'Release notes', 'é', 'Привет',
  '日本語', 'مرحبا', '👩‍👩‍👧', '\u{d83d}', '0', '-1', '1e309', 'NaN', '2026-12-27', 'x'.repeat(90)];
/** Empty, short, repeated, very long or cut off */
function text(): string {
  const whole = upTo(5, () => pick(PIECES).repeat(pick([1, 1, 1, 2, 80]))).join('');
  return pick([whole, whole, whole.slice(0, Math.floor(random() * whole.length))]);
}
/** What a sender can put in a JSON field: text, or a wrong type */
const field = (): unknown => pick([text(), text(), text(), null, -1, 1e21, true, [], {}]);

/** Tries the rule on 1,000 inputs, and shows the shortest input that breaks it */
async function always<T>(make: () => T, holds: (input: T) => boolean | Promise<boolean>): Promise<void> {
  seed = 166;
  const broken: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const input = make();
    const held = await (async () => holds(input))().catch(() => false); // a crash breaks the rule too
    if (!held) broken.push(inspect(input, { depth: 9, maxStringLength: 400 }));
  }
  const shortest = broken.sort((a, b) => a.length - b.length)[0];
  expect(shortest, `${broken.length} of 1000 inputs break the rule`).toBeUndefined();
}

const SIZES = [0, 900, 16_000, 60_000, 250_000, 700_000, 1_600_000];
const vault = mkdtempSync(join(tmpdir(), 'wikimem-rules-'));
mkdirSync(join(vault, '.wikimem', 'observer-reports'), { recursive: true });
for (const name of ['private', 'observer-reports/2026-12-27']) writeFileSync(join(vault, '.wikimem', `${name}.json`), '{}');
for (const size of SIZES) writeFileSync(join(vault, `${size}.md`), Buffer.alloc(size));
afterAll(() => rmSync(vault, { recursive: true, force: true }));

describe('the browser never gets a whole key from config.yaml, however deep, and sending it back loses none', () => {
  /** No other made-up text holds a "K", a 4 or an 8 */
  const key = (keys: string[]): unknown => {
    const made = pick([`K${keys.length}.`, `K${keys.length}.${'k'.repeat(random() * 200)}`, 48e11 + keys.length]);
    keys.push(String(made));
    return made;
  };
  const tree = (keys: string[], depth: number): Record<string, unknown> => Object.fromEntries(upTo(4, () => pick([
    () => [pick(['api_key', 'deepgram_api_key', 'google_client_secret']), key(keys)],
    () => [pick(['model', 'audio', text()]), depth > 0 ? tree(keys, depth - 1) : field()],
  ])()));
  it('for any config', () => always(() => {
    const keys: string[] = [];
    const providers = { ...tree(keys, 1), keys: { claude: key(keys), [text()]: key(keys), ollama_url: 'http://localhost:11434' } };
    return { config: { ...tree(keys, 3), providers }, keys };
  }, ({ config, keys }) => {
    const shown = maskConfigSecrets(config);
    const sent = JSON.stringify(shown);
    return !keys.some((k) => sent.includes(k)) && isDeepStrictEqual(restoreMasked(JSON.parse(sent), shown, config), config);
  }));
  it('for a key under processing.audio, and a short one', () => {
    const config = { api_key: 'short', processing: { audio: { deepgram_api_key: 'FAKE-DEEPGRAM-KEY' } } };
    expect(maskConfigSecrets(config)).toEqual({ api_key: 'sh…', processing: { audio: { deepgram_api_key: 'FAKE-DEE…' } } });
  });
});

describe('a name from outside gives a file that can be saved, and only in its own folder', () => {
  const canBeSaved = (name: string): boolean => !/[/\\\0]/.test(name) && !name.startsWith('.') && Buffer.byteLength(name) <= 255;
  it('for any webhook', () => always(() => {
    const item = { number: field(), title: field() };
    const event = { type: field(), channel: field() };
    const body = { action: field(), issue: item, pull_request: item, ref: field(), type: 'event_callback', event };
    return { from: pick(['issues', 'pull_request', 'push', 'slack']), body: pick([body, { ...body, command: text() }]) };
  }, ({ from, body }) => {
    const payload = from === 'slack' ? parseSlackWebhook({}, body) : parseGitHubWebhook({ 'x-github-event': from }, body);
    return payload !== null && canBeSaved(webhookFileName(payload, ''));
  }));
  it('for any page title', () => always(text, (title) => canBeSaved(pageFileName(title))));
  it('for any report date', () => always(() => pick([text(), `../${pick(['private', 'observer-reports'])}${text()}`]), async (date) => {
    const { found } = (await handleGetReport(vault, { date })) as { found: boolean };
    return (readObserverReport(vault, date) !== null) === (date === '2026-12-27')
      && found === ['', '2026-12-27'].includes(date.trim()); // no date asks for the newest report
  }));
  it('for "../" in a Slack event or a report date, a whole post as a title, and titles with no letters', () => {
    const payload = parseSlackWebhook({}, { type: 'event_callback', event: { type: 'x/../../up' } });
    expect(payload && webhookFileName(payload, '')).toMatch(/^slack-event\.x-\.\.-\.\.-up-slack-x-up-in-unknown-\w{12}\.md$/);
    expect(readObserverReport(vault, '../private')).toBeNull();
    expect(pageFileName('word '.repeat(75))).toHaveLength(202);
    expect(new Set(['===', '??', ''].map(pageFileName)).size).toBe(3);
  });
});

describe('an improve run never sends more than its budget pays for, nor more pages than its cap', () => {
  const sizesSent = (sizes: number[], options: ObserverOptions): number[] => pagesToImprove(sizes.map((size) =>
    ({ page: join(vault, `${size}.md`), score: 1, maxScore: 30, issues: ['x'] }) as PageScore), options)
    .chosen.map(({ page }) => Number(basename(page, '.md')));
  const amount = () => pick([undefined, null, 0, -1, 0.15, 0.5, 1.5, 2, 1e9, Infinity, -Infinity, NaN, '0.5', 'none', {}, random() * 9]) as number;
  it('for any pages, budget and cap', () => always(() => (
    { sizes: upTo(8, () => pick(SIZES)), options: { maxBudget: amount(), maxImprovements: amount() } }
  ), ({ sizes, options }) => {
    const sent = sizesSent(sizes, options);
    const usd = (sent.reduce((sum, size) => sum + size, 0) / 4) * 3e-6; // as the sync previews: ~4 characters a token, ~$3 per 1M
    return sent.length === 0 || (usd <= Number(options.maxBudget ?? 2) && sent.length <= Number(options.maxImprovements ?? 3));
  }));
  it('for a 1.6 MB page on a $0.50 budget', () =>
    expect(sizesSent([1_600_000, 900, 900, 900, 900], { maxBudget: 0.5, maxImprovements: 9 })).toEqual([900, 900, 900]));
});
