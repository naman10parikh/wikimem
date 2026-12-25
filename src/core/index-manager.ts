import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { VaultConfig } from './vault.js';

interface PageEntry {
  title: string;
  category: string;
  summary: string;
}

export async function updateIndex(
  config: VaultConfig,
  newPages: PageEntry[],
): Promise<void> {
  const indexPath = config.indexPath;
  let indexContent = existsSync(indexPath) ? readFileSync(indexPath, 'utf-8') : '';

  // Remove placeholder text after first real content is added
  indexContent = indexContent.replace(/\n_No sources ingested yet\.[^_]*_\n?/g, '\n');

  for (const page of newPages) {
    const link = `- [[${page.title}]] — ${page.summary}`;
    const sectionHeader = `## ${capitalize(page.category)}`;
    // The whole line: "## Concept" is not "## Concepts"
    const sectionLine = new RegExp(`^${escapeRegex(sectionHeader)}[ \\t]*$`, 'm');

    // Only a list item that starts with the link is its entry: another page's summary may name it too
    const entryLine = new RegExp(`^([ \\t]*[-*+] )\\[\\[${escapeRegex(page.title)}\\]\\].*$`, 'gm');

    if (entryLine.test(indexContent)) {
      // Update existing entry
      indexContent = indexContent.replace(entryLine, (_line, bullet: string) => `${bullet}${link.slice(2)}`);
    } else if (sectionLine.test(indexContent)) {
      // Add under existing section
      indexContent = indexContent.replace(sectionLine, () => `${sectionHeader}\n${link}`);
    } else {
      // Add new section
      indexContent += `\n${sectionHeader}\n${link}\n`;
    }
  }

  writeFileSync(indexPath, indexContent, 'utf-8');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
