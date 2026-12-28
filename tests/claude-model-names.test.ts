import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ClaudeProvider } from '../src/providers/claude.js';

const ROOT = process.cwd();
// Anthropic has retired these, so every call with one of them fails
const RETIRED = /claude-(?:2|3-|3\.|instant|sonnet-4-20250514|sonnet-4-5-20250929|opus-4-20250514|opus-4-1-20250805)[\w.-]*/g;

const read = (file: string): string => readFileSync(join(ROOT, file), 'utf-8');
const page = read('src/web/public/index.html');

/** Runs a piece of the web app's own script with stubs in place of the browser */
function run(source: string, stubs: Record<string, unknown>): unknown {
  return new Function(...Object.keys(stubs), source)(...Object.values(stubs));
}

describe('Claude model names a new user meets', () => {
  it('no page, doc or template offers a retired model', () => {
    const files = ['README.md', 'README-LAUNCH.md', 'docs/configuration.md'];
    for (const folder of ['src', 'templates', 'skills', 'examples']) {
      for (const name of readdirSync(join(ROOT, folder), { recursive: true }) as string[]) {
        if (/\.(ts|html|md|ya?ml|json)$/.test(name)) files.push(join(folder, name));
      }
    }
    const found = files.flatMap((file) => {
      const text = read(file).replace(/const _modelCosts = \{[\s\S]*?\};/, ''); // old prices stay on record
      return [...new Set(text.match(RETIRED) ?? [])].map((name) => `${file}: ${name}`);
    });
    expect(found).toEqual([]);
  });

  it('the docs and the Ask box name the model that is used when none is set', () => {
    const { defaultModel } = new ClaudeProvider(undefined, 'test-value') as unknown as { defaultModel: string };
    expect(read('README.md')).toContain(`| Claude | \`-p claude\` | \`${defaultModel}\` |`);
    expect(read('docs/configuration.md')).toContain(`claude  → ${defaultModel} `);
    expect(/id="query-model"[\s\S]*?<option value="([^"]+)"/.exec(page)![1]).toBe(defaultModel);
  });

  it('Settings shows a model saved by name that is not on its list', () => {
    const source = /const mkModelBlock = [\s\S]*?\n {10}\};/.exec(page)![0];
    const html = run(`${source}\nreturn mkModelBlock('ingest', '', '', 'ingest_company', 'ingest_model', '');`, {
      cd: { ingest_model: 'claude-opus-4-8' },
      esc: (text: string) => text,
    }) as string;
    expect(/<select[^>]*id="ingest-model"[\s\S]*?<\/select>/.exec(html)![0]).toContain('<option value="claude-opus-4-8" selected>');
  });

  it('Save stores the query model that Settings shows, not the one picked in the Ask box', async () => {
    const save = /async function saveProviderSettings\(\) \{[\s\S]*?\n {6}\}/.exec(page)![0];
    const changeCompany = /function onModelCompanyChange\([\s\S]*?\n {6}\}/.exec(page)![0];
    const picker = (value: string) => ({
      value,
      closest: () => ({ style: {} }),
      set innerHTML(options: string) { this.value = /value="([^"]*)"/.exec(options)![1]!; },
    });
    const askBox = picker('claude-sonnet-5-6');
    const settings = picker('claude-opus-4-8');
    const saved: string[] = [];
    const stubs = {
      document: {
        // Both pages have a #query-model, and the Ask box comes first
        getElementById: (id: string) => (id === 'query-model' ? askBox : id === 'provider-status' ? {} : null),
        querySelector: (path: string) => (path === '#settings-content #query-model' ? settings : null),
      },
      fetch: async (_url: string, init: { body: string }) => { saved.push(init.body); },
      setTimeout: () => undefined,
    };

    await run(`${save}\nreturn saveProviderSettings();`, stubs);
    run(`${changeCompany}\nonModelCompanyChange('query_company', 'query_model', 'query_api_key', 'openai');`, stubs);
    await run(`${save}\nreturn saveProviderSettings();`, stubs);

    expect(saved.map((body) => (JSON.parse(body) as { query_model: string }).query_model)).toEqual(['claude-opus-4-8', 'gpt-4o']);
    expect(askBox.value).toBe('claude-sonnet-5-6');
  });

  it('editing a pipeline step keeps a model saved by name that is not on its list', () => {
    const source = /function openAddPipeStepModal\(editIdx\) \{[\s\S]*?\n {6}\}/.exec(page)![0];
    const picker = { value: '', add: (option: { value: string }) => { picker.value = option.value; } };
    run(`${source}\nopenAddPipeStepModal(0);`, {
      document: { getElementById: (id: string) => (id === 'pipe-step-model' ? picker : { style: {} }) },
      pipeCustomSteps: [{ name: 'Summary', system_prompt: 'Shorten it.', model: 'claude-opus-4-8', position: 4 }],
      esc: (text: string) => text,
      setTimeout: () => undefined,
      Option: class { constructor(readonly text: string, readonly value: string) {} },
    });
    expect(picker.value).toBe('claude-opus-4-8');
  });
});
