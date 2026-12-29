/** A site that an earlier version published shows the log: every question a person asked, and where their files are. Publishing again takes that away and says so */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPublishCommand } from '../src/cli/commands/publish.js';
import { publishWiki, type PublishOptions } from '../src/core/publish.js';

const QUESTION = '[2026-04-11 10:22] query | Is Marjorie leaving the firm?';
const LOG_PAGE = `<h1>Wiki Log</h1><span class="category-badge category-log">log</span><p>${QUESTION}</p><a href="https://www.npmjs.com/package/wikimem">wikimem</a>`;
const OLD_PAGE = '<h1>Pluto</h1><span class="category-badge category-concept">concept</span><a href="https://www.npmjs.com/package/wikimem">wikimem</a>';

let root: string;
const at = (path: string, text: string): void => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const publish = (format: PublishOptions['format'] = ['html', 'rss', 'json-feed', 'digest']) => publishWiki(root, { outDir: join(root, '_site'), baseUrl: 'https://example.com', title: 'Notes', description: 'Notes', author: 'Me', format });
const shows = (word: string): string[] => (readdirSync(join(root, '_site'), { recursive: true }) as string[]).filter((path) => /\.\w+$/.test(path) && readFileSync(join(root, '_site', path), 'utf-8').includes(word)).sort();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wikimem-earlier-site-'));
  at('AGENTS.md', '# Schema\n');
  at('wiki/moon.md', '---\ntitle: Moon\ntype: concept\n---\nAbout the moon\n');
  at('wiki/log.md', `---\ntitle: Wiki Log\ntype: log\n---\n\n## ${QUESTION}\n`);
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

describe('publishing into the folder of an earlier site', () => {
  it('deletes each page and feed that shows the log, also those of a format that is not made this time', () => {
    for (const path of ['pages/log.html', 'pages/log-2.html']) at(`_site/${path}`, LOG_PAGE);
    for (const path of ['feed.xml', 'feed.json', 'digest.md', 'digest.html']) at(`_site/${path}`, `Wiki Log ${QUESTION}`);
    const { cleaned } = publish(['html']);
    expect(cleaned.sort()).toEqual(['digest.html', 'digest.md', 'feed.json', 'feed.xml', 'pages/log-2.html', 'pages/log.html']);
    expect(shows('Marjorie')).toEqual([]);
    expect(shows('About the moon')).toContain(join('pages', 'moon.html'));
  });

  it('does it also when no page is left to publish', () => {
    rmSync(join(root, 'wiki', 'moon.md'));
    at('_site/pages/log.html', LOG_PAGE);
    expect(publish()).toMatchObject({ pagesPublished: 0, cleaned: ['pages/log.html'] });
    expect(existsSync(join(root, '_site', 'pages', 'log.html'))).toBe(false);
  });

  it('keeps what a person put there, and a page of theirs that is only named log', () => {
    at('wiki/concepts/log.md', '---\ntitle: The logarithm\ntype: concept\n---\nAbout numbers\n');
    at('_site/pages/about-me.html', '<p>Hello</p>');
    at('_site/CNAME', 'example.com');
    expect(publish()).toMatchObject({ cleaned: [], leftOver: [] });
    expect(shows('Hello')).toEqual([join('pages', 'about-me.html')]);
    expect(shows('About numbers')).toContain(join('pages', 'log.html'));
    expect(existsSync(join(root, '_site', 'CNAME'))).toBe(true);
  });

  it('leaves the log at home when it was renamed or moved', () => {
    at('wiki/archive/journal.md', readFileSync(join(root, 'wiki', 'log.md'), 'utf-8'));
    publish();
    expect(shows('Marjorie')).toEqual([]);
  });

  it('names on the screen what it took away, and what it left', () => {
    at('_site/pages/log.html', LOG_PAGE);
    at('_site/pages/pluto.html', OLD_PAGE); // a page that is no longer in the wiki
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => { said.push(line); });
    const program = new Command();
    registerPublishCommand(program);
    program.parse(['node', 'wikimem', 'publish', '--vault', root, '--out', join(root, '_site')]);
    expect(said.join('\n')).toMatch(/no longer do: pages\/log\.html[\s\S]*online or in git[\s\S]*not made by this one: pages\/pluto\.html/);
    expect(existsSync(join(root, '_site', 'pages', 'pluto.html'))).toBe(true);
  });
});
