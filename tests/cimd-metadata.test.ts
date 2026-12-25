import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Command } from 'commander';
import { registerServeCommand } from '../src/cli/commands/serve.js';
import { DEFAULT_CIMD_URL } from '../src/core/mcp-client/cimd.js';

describe('the client metadata document', () => {
  it.each(['src/web/public', 'public'])('in %s allows the callback of `wikimem serve` on its default port', (dir) => {
    const program = new Command();
    registerServeCommand(program);
    const port = String(program.commands[0]!.opts()['port']);
    expect(port).toMatch(/^\d+$/);

    const doc = JSON.parse(
      readFileSync(join(process.cwd(), dir, '.well-known', 'oauth-client-metadata.json'), 'utf-8'),
    ) as { client_id: string; redirect_uris: string[] };
    expect(doc.client_id).toBe(DEFAULT_CIMD_URL);
    expect(doc.redirect_uris).toContain(`http://localhost:${port}/api/mcp-client/callback`);
  });
});
