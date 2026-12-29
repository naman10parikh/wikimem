import type {
  LLMProvider,
  LLMOptions,
  LLMMessage,
  LLMResponse,
  ProviderChainConfig,
  ProviderChainId,
} from './types.js';
import { ClaudeProvider, ModelNotFoundError } from './claude.js';
import { OpenAIProvider } from './openai.js';
import { OllamaProvider } from './ollama.js';
import type { UserConfig } from '../core/config.js';
import { runWithClaudeCode, isClaudeCodeAvailable, getClaudeCodeCostInfo } from '../core/claude-code.js';

/**
 * LLMProvider backed by the Claude Code CLI (`claude -p`).
 *
 * Uses the caller's Claude Code Max/Pro subscription — no API key needed.
 * Token counts are reported as 0 because the CLI does not expose them;
 * cost is tracked via call count and wall-clock duration in
 * `getClaudeCodeCostInfo()`.
 */
export class ClaudeCodeProvider implements LLMProvider {
  readonly name = 'claude-code';

  private readonly timeoutMs: number;

  constructor(timeoutMs?: number) {
    this.timeoutMs = timeoutMs ?? 120_000;
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    const systemPrompt =
      options?.systemPrompt ??
      messages.find((m) => m.role === 'system')?.content ??
      '';
    const userContent = messages
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n\n');

    const text = await runWithClaudeCode(systemPrompt, userContent, {
      timeoutMs: this.timeoutMs,
    });

    // Token counts unavailable from CLI — cost tracked via getClaudeCodeCostInfo()
    return {
      content: text,
      model: 'claude-code-cli',
      tokensUsed: { input: 0, output: 0 },
    };
  }

  async isAvailable(): Promise<boolean> {
    return isClaudeCodeAvailable();
  }

  /** Aggregate cost info for all Claude Code calls in this process. */
  getCostInfo() {
    return getClaudeCodeCostInfo();
  }
}

export function normalizeProviderId(name: string): ProviderChainId | null {
  const n = name.trim().toLowerCase();
  if (n === 'claude' || n === 'anthropic') return 'claude';
  if (n === 'openai' || n === 'gpt') return 'openai';
  if (n === 'ollama' || n === 'local') return 'ollama';
  return null;
}

function dedupeChain(ids: ProviderChainId[]): ProviderChainId[] {
  const seen = new Set<ProviderChainId>();
  const out: ProviderChainId[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function resolveAnthropicKey(config: ProviderChainConfig): string | undefined {
  return config.keys?.anthropic ?? process.env['ANTHROPIC_API_KEY'];
}

function resolveOpenaiKey(config: ProviderChainConfig): string | undefined {
  return config.keys?.openai ?? process.env['OPENAI_API_KEY'];
}

function resolveOllamaBaseUrl(config: ProviderChainConfig): string | undefined {
  return config.keys?.ollama_url ?? process.env['OLLAMA_BASE_URL'];
}

function shouldIncludeInChain(id: ProviderChainId, config: ProviderChainConfig): boolean {
  if (id === 'claude') return !!resolveAnthropicKey(config);
  if (id === 'openai') return !!resolveOpenaiKey(config);
  return true;
}

function createConcreteProvider(id: ProviderChainId, config: ProviderChainConfig): LLMProvider {
  // The model belongs to the primary provider; a fallback does not have it and uses its own default
  const model = id === config.primary ? config.model : undefined;
  if (id === 'claude') return new ClaudeProvider(model, resolveAnthropicKey(config));
  if (id === 'openai') return new OpenAIProvider(model, resolveOpenaiKey(config));
  return new OllamaProvider(model, resolveOllamaBaseUrl(config));
}

/**
 * Ordered LLM provider that tries each backend until one succeeds. By default a cloud vault goes on to OpenAI and then
 * to Ollama, and a vault on Ollama goes on to nobody.
 * Providers without credentials are omitted from the chain.
 */
class FallbackLLMProvider implements LLMProvider {
  readonly name: string;

  constructor(private readonly providers: LLMProvider[]) {
    if (providers.length === 0) {
      throw new Error(
        'Provider chain is empty. Set API keys (e.g. ANTHROPIC_API_KEY) or configure providers.keys in config.yaml.',
      );
    }
    this.name = `chain:${this.providers.map((p) => p.name).join('→')}`;
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    const errors: string[] = [];
    for (const p of this.providers) {
      try {
        return await p.chat(messages, options);
      } catch (err: unknown) {
        // Going on would switch to another company with every call, and nobody would learn why
        if (err instanceof ModelNotFoundError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`[${p.name}] ${msg}`);
      }
    }
    throw new Error(`All providers in chain failed:\n${errors.join('\n')}`);
  }

  async isAvailable(): Promise<boolean> {
    for (const p of this.providers) {
      if (await p.isAvailable()) return true;
    }
    return false;
  }
}

/**
 * Build a fallback chain: try `primary`, then each entry in `fallback`, skipping providers without keys.
 */
export function createProviderChain(config: ProviderChainConfig): LLMProvider {
  const primary = config.primary;
  const rawOrder = [primary, ...config.fallback];
  const deduped = dedupeChain(rawOrder);

  const instances: LLMProvider[] = [];
  for (const id of deduped) {
    if (!shouldIncludeInChain(id, config)) continue;
    instances.push(createConcreteProvider(id, config));
  }

  return new FallbackLLMProvider(instances);
}

export function createProvider(
  name: string,
  options?: { model?: string; apiKey?: string; baseUrl?: string },
): LLMProvider {
  switch (name.toLowerCase()) {
    case 'claude':
    case 'anthropic':
      return new ClaudeProvider(options?.model, options?.apiKey);
    case 'openai':
    case 'gpt':
      return new OpenAIProvider(options?.model, options?.apiKey);
    case 'ollama':
    case 'local':
      return new OllamaProvider(options?.model, options?.baseUrl);
    case 'claude-code':
    case 'cc':
      return new ClaudeCodeProvider();
    default:
      throw new Error(
        `Unknown provider: "${name}".\n` +
          'Supported providers:\n' +
          '  claude       — Anthropic (requires ANTHROPIC_API_KEY)\n' +
          '  openai       — OpenAI (requires OPENAI_API_KEY)\n' +
          '  ollama       — Local models (requires Ollama running)\n' +
          '  claude-code  — Claude Code CLI (uses your subscription)\n' +
          'Set in config.yaml:  provider: claude',
      );
  }
}

function legacyApiKeyForProvider(
  provider: string | undefined,
  apiKey: string | undefined,
): { anthropic?: string; openai?: string } {
  if (!apiKey) return {};
  const p = (provider ?? 'claude').toLowerCase();
  if (p === 'claude' || p === 'anthropic') return { anthropic: apiKey };
  if (p === 'openai' || p === 'gpt') return { openai: apiKey };
  return {};
}

/** The config.yaml key that belongs to the overriding provider; never another provider's key. */
function configKeyForOverride(userConfig: UserConfig, override: string): string | undefined {
  const keys = userConfig.providers?.keys;
  const legacy = legacyApiKeyForProvider(userConfig.provider, userConfig.api_key);
  const id = normalizeProviderId(override);
  if (id === 'claude') return keys?.anthropic ?? legacy.anthropic;
  if (id === 'openai') return keys?.openai ?? legacy.openai;
  return undefined;
}

/** The provider that runs a model of this name */
function providerForModel(model: string): ProviderChainId | null {
  if (model.startsWith('gemini-')) return null; // Settings lists Gemini, but no provider here runs it
  if (model.startsWith('claude')) return 'claude';
  return /^(gpt-(?!oss)|chatgpt-|ft:|o\d)/.test(model) ? 'openai' : 'ollama';
}

/**
 * The config with one area's own model, key and base URL (e.g. `query_model`) in place of the shared ones.
 * The web Settings page saves a model on every save, a Claude one by default. A model made for another provider
 * than the vault's is left out, and its key too, so a key never reaches the wrong provider.
 */
export function configForArea(userConfig: UserConfig, area: 'ingest' | 'query' | 'observer'): UserConfig {
  const block = userConfig.providers;
  const id = normalizeProviderId(block?.primary ?? userConfig.provider ?? 'claude');
  const areaModel = userConfig[`${area}_model` as const];
  const fits = !areaModel || (id !== null && providerForModel(areaModel) === id);
  const apiKey = fits ? userConfig[`${area}_api_key` as const] : undefined;
  const baseUrl = userConfig[`${area}_base_url` as const];

  const keys = { ...block?.keys };
  if (apiKey && id === 'claude') keys.anthropic = apiKey;
  if (apiKey && id === 'openai') keys.openai = apiKey;
  if (baseUrl) keys.ollama_url = baseUrl; // Only Ollama takes a base URL, as in the web query stream

  return {
    ...userConfig,
    // The Settings list names local models "ollama/<model>"; Ollama itself knows them without the prefix
    model: areaModel && fits ? areaModel.replace(/^ollama\//, '') : userConfig.model,
    // With `providers.primary` set, api_key belongs to the legacy `provider`, which may be a different one
    api_key: block?.primary ? userConfig.api_key : apiKey || userConfig.api_key,
    providers: { ...block, keys },
  };
}

/** Who answers a question from the web page, and with what */
export interface AskTarget {
  provider: ProviderChainId | 'claude-code';
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

/**
 * The model that a person picked in the Ask box answers, or else the vault's own. The question comes with pages of the
 * wiki, so it goes to that company alone, and with a key only if the key belongs to that company.
 */
export function askTarget(userConfig: UserConfig, picked: { provider?: string; model?: string }): AskTarget {
  if (!picked.provider && !picked.model && userConfig.llm_mode === 'claude-code') return { provider: 'claude-code' };

  const own = configForArea(userConfig, 'query');
  const ownName = userConfig.providers?.primary ?? userConfig.provider ?? 'claude';
  const ownId = normalizeProviderId(ownName);
  const id = picked.provider ? normalizeProviderId(picked.provider) : picked.model ? providerForModel(picked.model) : ownId;
  // Never guess: falling back to Claude would send a local vault's text to a cloud API
  if (!id) throw new Error(`No provider here runs "${picked.provider || picked.model || ownName}". Use claude, openai or ollama.`);

  // The key saved beside the query model belongs to the company that makes that model
  const keyOwner = userConfig.query_model ? providerForModel(userConfig.query_model) : ownId;
  return {
    provider: id,
    model: (picked.model || (id === ownId ? own.model : undefined))?.replace(/^ollama\//, ''),
    apiKey: (keyOwner === id && userConfig.query_api_key) || configKeyForOverride(userConfig, id),
    baseUrl: own.providers?.keys?.ollama_url,
  };
}

/**
 * Resolve LLM provider from vault config: uses `providers` fallback chain when `providers.primary` is set,
 * otherwise the legacy single `provider` field.
 *
 * @param opts.providerOverride — e.g. CLI `-p openai` forces a single provider (no chain).
 * @param opts.area — the task, so that the model and key saved for it in Settings are used.
 */
export function createProviderFromUserConfig(
  userConfig: UserConfig,
  opts?: { providerOverride?: string; model?: string; area?: 'ingest' | 'query' | 'observer' },
): LLMProvider {
  if (opts?.area) userConfig = configForArea(userConfig, opts.area);
  if (userConfig.llm_mode === 'claude-code' && !opts?.providerOverride) {
    return new ClaudeCodeProvider();
  }

  // The configured model belongs to the configured provider; another provider uses its own default.
  const configured = userConfig.providers?.primary ?? userConfig.provider ?? 'claude';
  const switchesProvider =
    !!opts?.providerOverride &&
    normalizeProviderId(opts.providerOverride) !== normalizeProviderId(configured);
  const model = opts?.model ?? (switchesProvider ? undefined : userConfig.model);

  if (opts?.providerOverride) {
    return createProvider(opts.providerOverride, {
      model,
      apiKey: configKeyForOverride(userConfig, opts.providerOverride),
      baseUrl: userConfig.providers?.keys?.ollama_url ?? process.env['OLLAMA_BASE_URL'],
    });
  }

  const block = userConfig.providers;
  if (block?.primary) {
    const primary = normalizeProviderId(block.primary);
    if (!primary) {
      // Never guess: falling back to Claude would send a local vault's text to a cloud API
      throw new Error(
        `Unknown providers.primary in config.yaml: "${block.primary}". Use claude, openai or ollama.`,
      );
    }
    // A local vault goes to a cloud API only when its owner names one in `fallback`. YAML reads one name there as a
    // string and an empty line as null
    const fallbackRaw = [block.fallback ?? (primary === 'ollama' ? [] : ['openai', 'ollama'])].flat();
    const fallbackIds = fallbackRaw
      .map((n) => normalizeProviderId(String(n)))
      .filter((x): x is ProviderChainId => x !== null);

    const legacy = legacyApiKeyForProvider(userConfig.provider, userConfig.api_key);

    return createProviderChain({
      primary,
      fallback: fallbackIds,
      keys: {
        anthropic: block.keys?.anthropic ?? legacy.anthropic,
        openai: block.keys?.openai ?? legacy.openai,
        ollama_url: block.keys?.ollama_url,
      },
      model,
    });
  }

  return createProvider(userConfig.provider ?? 'claude', {
    model,
    apiKey: userConfig.api_key,
    baseUrl: userConfig.providers?.keys?.ollama_url,
  });
}
