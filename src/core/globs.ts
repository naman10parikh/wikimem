/**
 * File patterns, as `wikimem init` and the connectors take them. What shuts a file out is read widely, as .gitignore does:
 * a pattern that misses sends the file to the LLM provider.
 */
import { isAbsolute, relative, resolve } from 'node:path';

/** Convert a shell-style glob to an anchored regex. Supports `*`, `**`, `?`. */
export function globToRegex(pattern: string): RegExp {
  let src = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i]!;
    if (pattern.startsWith('**/', i)) {
      src += '(?:.*/)?'; // any number of whole folders: **/notes.md is not my-notes.md
      i += 3;
    } else if (pattern.startsWith('**', i)) {
      src += '.*';
      i += 2;
    } else if (ch === '*') {
      src += '[^/]*';
      i++;
    } else if (ch === '?') {
      src += '[^/]';
      i++;
    } else {
      src += '.+^$()|{}[]\\'.includes(ch) ? '\\' + ch : ch;
      i++;
    }
  }
  return new RegExp('^' + src + '$');
}

/** Split a comma-separated list. A comma inside braces belongs to its pattern: *.{key,pem} is *.key and *.pem */
export function splitGlobs(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '{') depth++;
    else if (input[i] === '}') depth--;
    else if (input[i] === ',' && depth <= 0) {
      parts.push(input.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(input.slice(from));
  // A brace that never closes is part of a name, and must not swallow the patterns after it
  return (depth === 0 ? parts : input.split(',')).map((part) => part.trim()).filter(Boolean).flatMap(expandBraces);
}

function expandBraces(pattern: string): string[] {
  const [, before = '', choices, after = ''] = /^(.*)\{([^{}]*,[^{}]*)\}(.*)$/s.exec(pattern) ?? [];
  if (choices === undefined) return [pattern];
  return choices.split(',').flatMap((choice) => expandBraces(before + choice.trim() + after));
}

/** The patterns, and for one that names a full path, or a path from where the person stands, also the part inside the folder */
export function patternsInside(folder: string, patterns: string[] | undefined): string[] {
  return (patterns ?? []).flatMap((pattern) => {
    const inside = relative(folder, resolve(pattern));
    return inside && !inside.startsWith('..') && !isAbsolute(inside) ? [pattern, inside] : [pattern];
  });
}

/** Whether a pattern shuts a file out. A name without a slash counts in every folder, and a folder shuts out all that is in it. */
export function isShutOut(relPath: string, patterns: string[]): boolean {
  const parts = relPath.normalize('NFC').split(/[\\/]/);
  return patterns.some((given) => {
    const pattern = given.normalize('NFC').replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/+$/, '');
    const re = new RegExp(globToRegex(pattern).source, 'i');
    if (!pattern.includes('/') && parts.some((part) => re.test(part))) return true;
    return parts.some((_, i) => re.test(parts.slice(0, i + 1).join('/')));
  });
}
