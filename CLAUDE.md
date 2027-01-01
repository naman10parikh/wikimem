@AGENTS.md

# Claude Code notes for WikiMem

Everything about what WikiMem does, its tools and what not to do is in `AGENTS.md`, imported above. This file keeps
only what is specific to Claude Code.

## The harness in this repository

- `.claude/settings.json`: two `PreToolUse` hooks. `block-dangerous-commands.cjs` stops some destructive shell commands, not every one, so look before you delete;
  `protect-secrets.cjs` stops some reads and writes of key files, not every one: it lets a vault's `config.yaml` and `.wikimem/tokens.json` through.
- `.claude/commands/update-wiki.md`: `/update-wiki <source>` adds a source to the wiki by hand.
- `.claude-plugin/`: the Claude Code plugin (`plugin.json`, `marketplace.json`). It ships `skills/`, the two
  WikiMem sub-agents, the `/wikimem-*` commands in `templates/claude-commands/`, the vault hook in
  `hooks/hooks.json` and the MCP server in `.mcp.json`. Check it with `claude plugin validate .`.

## MCP servers

- `.mcp.json` holds only WikiMem's own server, so it is safe for anyone who installs the plugin.
- `.mcp.dev.json` holds the servers used while developing (GitHub, Context7 and an
  Obsidian server, which opens the folder you start Claude Code in, not only `brain/`). Load them with `claude --mcp-config .mcp.dev.json`. The GitHub server reads
  `GITHUB_PERSONAL_ACCESS_TOKEN` from your environment.

## Operating model

Act, then verify. Run the gate in `AGENTS.md` before you say a change is done, and test a
UI change in the running app: start `node dist/index.js serve --vault <scratch-vault> --port 3456`, then run
`node scripts/vibe-audit.mjs <tag>` (set `WIKIMEM_AUDIT_PORT` for another port). It does not notice a view, dialog or shortcut that opens nothing, so look at its screenshots. It exits 1 when a step fails or a view logs a
console error; its summary says which. The scratch vault needs the pages
`artificial-intelligence`, `Andrej Karpathy` and `transformer-architecture`, which the script opens.
