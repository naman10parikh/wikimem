/**
 * Cleans the HTML of a wiki page, which may come from the web, another person or a model: only these tags and attributes
 * are written, every value escaped, and all else shows as text. The web app is one file, so src/web/public/index.html
 * holds the same rules; tests/web-page-text.test.ts checks that both give the same result.
 */

const TAGS = new Set(
  'a abbr address article aside b blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input ins kbd li main mark nav ol p picture pre q rp rt ruby s samp section small source span strike strong sub summary sup table tbody td tfoot th thead time tr tt u ul var audio video wbr'.split(' '),
);
const ATTRS = new Set(
  'align alt checked colspan controls datetime dir height lang loading loop media muted open rel reversed rowspan scope sizes span start title type valign value width'.split(' '),
);
const STYLE =
  /^\s*(?:(?:background-)?color|(?:text|vertical)-align|float|font-(?:size|style|weight)|text-decoration|(?:max-|min-)?(?:height|width)|border-radius)\s*:[\w\s#%.,()+*-]+$/i;
/** One tag with well-formed attributes, one comment, or text */
const PART =
  /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z0-9]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?)*)\s*\/?>|[^<]+|</gi;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Escapes text that is HTML already: &lt; stays as it is */
const escapeHtmlText = (s: string): string =>
  escape(s).replace(/&amp;(#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]{1,31});/gi, '&$1;');

/** The value of an attribute as the browser reads it */
const plainAttr = (s: string): string =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (_, dec?: string, hex?: string, name?: string) =>
    name ? NAMED[name.toLowerCase()] ?? '' : String.fromCodePoint(Math.min(dec ? +dec : parseInt(hex ?? '0', 16), 0x10ffff)));

/** http, https, mailto, a place in this page or a path of this site. Browsers skip blanks before the colon */
function safeUrl(url: string): boolean {
  const scheme = /^([^/?#]*?):/.exec(url.replace(/[\x00-\x20]/g, ''))?.[1];
  return scheme === undefined || /^(?:https?|mailto)$/i.test(scheme);
}

function safeAttr(tag: string, name: string, value: string): boolean {
  if (name === 'href' || name === 'poster') return safeUrl(value);
  if (name === 'src') return safeUrl(value) || (tag === 'img' && /^data:image\//i.test(value));
  if (name === 'srcset') return value.split(',').every((one) => safeUrl(one.trim()));
  if (name === 'class') return /^language-\S*$/.test(value);
  if (name === 'style') return value.split(';').every((one) => !one.trim() || STYLE.test(one));
  if (name === 'target') return value === '_blank';
  return ATTRS.has(name);
}

export function cleanHtml(html: string): string {
  return html.replace(PART, (part: string, end?: string, name = '', attrs = '') => {
    if (part.startsWith('<!--')) return '';
    const tag = name.toLowerCase();
    const tickBox = tag === 'input' && /\btype\s*=\s*["']?checkbox\b/i.test(attrs);
    if (!TAGS.has(tag) || (tag === 'input' && !tickBox)) return escapeHtmlText(part);
    if (end) return `</${tag}>`;
    let out = `<${tag}`;
    for (const [, key = '', quoted, single, bare] of attrs.matchAll(ATTR)) {
      const attr = key.toLowerCase();
      const value = plainAttr(quoted ?? single ?? bare ?? '');
      if (safeAttr(tag, attr, value)) out += ` ${attr}="${escape(value)}"`;
    }
    return out + (tickBox ? ' disabled>' : '>');
  });
}
