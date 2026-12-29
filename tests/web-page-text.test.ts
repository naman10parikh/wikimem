/** Text from a file, a website or a model is shown in the web app and the published site, never run. The seed is fixed, so a failure repeats. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanHtml } from '../src/core/clean-html.js';
import { publishWiki } from '../src/core/publish.js';
import { writeWikiPage } from '../src/core/vault.js';

const page = readFileSync(join(process.cwd(), 'src', 'web', 'public', 'index.html'), 'utf-8');
const part = (pattern: RegExp): string => pattern.exec(page)?.[0] ?? '';

/** The page's own functions, with a Markdown renderer that hands on all text as HTML, the worst there can be */
const app = new Function('marked', [
  ...(page.match(/^ {6}function esc\(s\).*(?:\n {8}.*)*(?:\n {6}\})?/gm) ?? []), // the last one counts, as in the page
  part(/(?<=breaks: false \}\);\n {6}\}\n)[\s\S]*?(?= {6}function addCopyButtons)/),
  part(/ {8}function injectCitations[\s\S]*?\n {8}\}/),
  'return { esc, renderMarkdown, renderWikilinks, injectCitations };',
].join('\n'))({ parse: (text: string) => text }) as {
  esc: (text: unknown) => string;
  renderMarkdown: (text: string) => string;
  renderWikilinks: (html: string) => string;
  injectCitations: (html: string, sources: string[]) => string;
};

let seed = 166;
function random(): number { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}
const PIECES = ['<', '>', '"', "'", '&', '=', ' ', '\n', '/', '`', '\\', '\0', '\t', '<!--', '-->', ']]>', '<![CDATA[', '[[', ']]', '[1]', '[2]', 'text', 'x',
  '<img src=x', ' onerror=ran(1)', ' onerror="ran(1)"', ' onclick=', '<a href=', '<a href="', "<a title='", 'javascript:ran(1)', 'java\tscript:ran(1)',
  '&#106;avascript:ran(1)', 'javascript&colon;ran(1)', ' JaVaScRiPt:ran(1)', 'vbscript:x', 'data:text/html,<script>', '</a>', '<br/>', '<p align="center">',
  '<svg onload=ran(1)>', '<script>', '</script>', '<style>', '</style>', '<iframe srcdoc="<script>">', '<math><mtext>', '<details open ontoggle=ran(1)>',
  '<form action=', '<input type=checkbox', '<input type="text"', ' style="', 'position:fixed', ' id=state', ' srcset="x, javascript:ran(1) 2x"', "');ran(1);//"];
const text = (): string => Array.from({ length: Math.floor(random() * 12) }, () => PIECES[Math.floor(random() * PIECES.length)]).join('');

/** Why a browser would run or load something from this HTML, or nothing when it is safe */
function danger(html: string): string | undefined {
  const tags = /<\/?([a-z][a-z0-9]*)((?: [a-z-]+="[^"<>]*")*)(?: disabled)?>/g;
  if (/[<>]/.test(html.replace(tags, ''))) return 'a loose < or >';
  for (const [, tag = '', attrs = ''] of html.matchAll(tags)) {
    if (/^(script|style|iframe|object|embed|svg|math|form|button|textarea|title|meta|link|base|template)$/.test(tag)) return tag;
    for (const [, name = '', value = ''] of attrs.matchAll(/ ([a-z-]+)="([^"]*)"/g)) {
      if (name.startsWith('on') && !/^(event\.preventDefault\(\);if\(!state\.editing\))?openPage\(this\.dataset\.(wikilink|title)\)$/.test(value)) return name;
      if (name === 'id' || (name === 'style' && /position|url|javascript/i.test(value) && !value.startsWith('color:var('))) return name;
      const address = value.replace(/&#39;/g, "'").replace(/&(amp|quot|lt|gt);/g, '-').replace(/[\0-\x20]/g, '').toLowerCase();
      if (/^(href|src|srcset)$/.test(name) && /^[^/?#]*:/.test(address) && !/^(https?|mailto):/.test(address)) return `${name} ${address}`;
    }
  }
  return undefined;
}

describe('text in the web app', () => {
  it('is escaped for every place in HTML, by one function', () => {
    expect(app.esc('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect([undefined, null, '', 0].map((value) => app.esc(value))).toEqual(['', '', '', '0']);
  });

  it('never runs, whatever a page, an answer or its sources hold', () => {
    const broken = Array.from({ length: 2000 }, () => ({ body: text(), sources: [text(), text()] }))
      .map((input) => ({ ...input, why: danger(app.injectCitations(app.renderWikilinks(app.renderMarkdown(input.body)), input.sources)) }))
      .filter(({ why }) => why).sort((a, b) => a.body.length - b.body.length);
    expect(broken[0], `${broken.length} of 2000 texts would run`).toBeUndefined();
  });

  it('keeps the HTML that pages use', () => {
    for (const html of ['<details open=""><summary>More</summary>Inside</details>', 'Press <kbd>Cmd</kbd><br>H<sub>2</sub>O &amp; more &nbsp;',
      '<p align="center"><img src="https://example.com/a.png?b=1&amp;c=2" alt="A &quot;b&quot;" width="200"></p>',
      '<a href="#top">up</a> <a href="notes/day.md">day</a> <a href="mailto:me@example.com" title="It&#39;s me">mail</a>',
      '<table><tbody><tr><td align="right" colspan="2">1</td></tr></tbody></table>', '<pre><code class="language-c++">a &lt; b\n</code></pre>',
      '<ul><li><input checked="" type="checkbox" disabled> done</li></ul>', '<img src="data:image/png;base64,iVBORw0KGgo=">',
      '<picture><source media="(min-width: 600px)" srcset="a.png 1x, b.png 2x"></picture>', '<span style="color: red; text-align: center">x</span>']) {
      expect(app.renderMarkdown(html)).toBe(html);
    }
    expect(app.renderMarkdown('a <!-- hidden --> <Widget> b')).toBe('a  &lt;Widget&gt; b');
  });

  it('links a page by its exact title', () => {
    expect(app.renderWikilinks(app.renderMarkdown('[[It&#39;s A &amp; B]]'))).toContain('data-wikilink="It&#39;s A &amp; B"');
    expect(app.renderWikilinks(app.renderMarkdown('<img alt="[[" title="]]">'))).toBe('<img alt="[[" title="]]">');
  });

  it('reaches a button as data, since the browser undoes an escape inside a handler', () => {
    const inside = /\son[a-z]+=(?:"[^"]*|'[^']*)(?:\$\{|\+\s*)(?:esc|mcpEscape|JSON\.stringify)\(/g;
    expect(page.match(inside) ?? []).toEqual([]);
  });

  it('opens an address from another server only when it is a web page', () => {
    const webUrl = new Function(`${part(/ {6}function webUrl[\s\S]*?\n {6}\}/)}\nreturn webUrl;`)() as (url: unknown) => string;
    expect(['https://a.example/x', 'http://localhost:1/', 'javascript:ran(1)', ' javascript:ran(1)', 'data:text/html,x', undefined].map(webUrl))
      .toEqual(['https://a.example/x', 'http://localhost:1/', '', '', '', '']);
  });
});

describe('a script from the web', () => {
  it('is loaded in one exact version, and run only if it matches its hash', () => {
    const scripts = page.match(/<script[^>]*\ssrc=[^>]*>/g) ?? [];
    expect(scripts).toHaveLength(3);
    for (const script of scripts) {
      expect(script).toMatch(/ src="https:\/\/[^"]+@\d+\.\d+\.\d+\/[^"]+" integrity="sha(256-[\w+/]{43}|384-[\w+/]{64}|512-[\w+/]{86}=)=?" crossorigin="anonymous">$/);
    }
    expect(page.match(/\bimport\(\s*["'`]https?:|createElement\(\s*["'`]script/g)).toBeNull();
  });
});

describe('text in the published site', () => {
  it('is cleaned by the same rules as in the web app', () => {
    const texts = Array.from({ length: 1000 }, text);
    expect(texts.map(cleanHtml)).toEqual(texts.map(app.renderMarkdown));
  });

  it('never runs, whatever a page or its details hold', () => {
    const root = mkdtempSync(join(tmpdir(), 'wikimem-publish-text-'));
    try {
      const attack = '"><img src=x onerror=ran(1)>';
      const inTag = '<p title="```x/onmouseover=ran(1)//\ncode\n```">'; // code inside the value of an attribute
      for (let i = 0; i < 40; i++) {
        writeWikiPage(join(root, 'wiki', `p${i}.md`), [inTag, ...Array.from({ length: 25 }, text)].join('\n\n'),
          { title: `${attack}${i}`, type: attack, summary: attack, updated: `2026-12-28 (${attack})` });
      }
      publishWiki(root, { outDir: join(root, 'site'), baseUrl: 'https://example.com', title: attack, description: attack, author: attack, format: ['html', 'digest'] });
      for (const name of ['index', 'digest', ...Array.from({ length: 40 }, (_, i) => `pages/p${i}`)]) {
        const html = readFileSync(join(root, 'site', `${name}.html`), 'utf-8');
        expect(html, name).not.toContain('<img src=x');
        expect(danger(/<div class="prose">([\s\S]*?)<\/article>/.exec(html)?.[1]?.replace(/<\/div>\s*(<aside[\s\S]*)?$/, '') ?? ''), name).toBeUndefined();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
