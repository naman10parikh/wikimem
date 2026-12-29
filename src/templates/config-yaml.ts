import { stringify } from 'yaml';

export function getDefaultConfig(template: string): string {
  return `# wikimem configuration
# Docs: https://github.com/naman10parikh/wikimem

# LLM Provider (legacy single provider — ignored when a providers block is set)
provider: claude          # claude | openai | ollama
model: ~                  # Leave empty for provider default
# api_key: ~              # Set via ANTHROPIC_API_KEY or OPENAI_API_KEY env var

# Optional: fallback chain (SUP-003) — try primary, then each fallback on failure
# Without a fallback list a cloud provider goes on to openai and then ollama, and ollama goes on to nobody
# providers:
#   primary: claude
#   fallback:
#     - openai
#     - ollama
#   keys:
#     anthropic: sk-ant-...
#     openai: sk-...
#     ollama_url: http://localhost:11434

# Embeddings (for semantic search)
embeddings:
  provider: auto            # gemini | openai | local | auto (auto-detect from env)
  # model: ~                # Leave empty for provider default
  # GOOGLE_API_KEY env var for Gemini, OPENAI_API_KEY for OpenAI
  # 'local' works offline with zero deps (hash-based, lower quality)

# Vault Settings
vault:
  name: ${JSON.stringify(`My ${capitalize(template)} Wiki`)}
  template: ${stringify(template, { lineWidth: 0 }).trimEnd()}   # personal | research | business | codebase

# Automation 2: External Source Scraping
# Configure sources to scrape on schedule
sources: []
# Example:
# sources:
#   - name: "HN Top Stories"
#     type: rss
#     url: "https://hnrss.org/frontpage"
#     schedule: "0 8 * * *"       # Daily at 8am
#
#   - name: "GitHub Trending"
#     type: github
#     query: "stars:>100 created:>7d language:typescript"
#     schedule: "0 12 * * MON"    # Weekly on Monday
#
#   - name: "Blog Feed"
#     type: rss
#     url: "https://example.com/feed.xml"
#     schedule: "0 */6 * * *"     # Every 6 hours

# Automation 3: Self-Improvement
improve:
  enabled: true
  schedule: "0 3 * * *"          # Daily at 3am
  threshold: 80                   # Score threshold (0-100)
  # Set to false to require manual approval before changes
  auto_apply: false

# Search
search:
  engine: bm25                   # bm25 | semantic | hybrid
  # bm25: keyword search (built-in, no API needed)
  # semantic: embedding-based similarity (requires embeddings config)
  # hybrid: combines bm25 + semantic via reciprocal rank fusion

# Processing
# Pictures, recordings, videos and PDFs are always taken in. With a cloud provider, a picture goes to Anthropic when
# ANTHROPIC_API_KEY is set, and sound goes to OpenAI or Deepgram when their key is set. With Ollama both stay here.
processing:
  audio:
    enabled: false               # true with whisper: sound stays on this computer with any provider
    provider: whisper            # the Whisper tool installed on this computer
`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
