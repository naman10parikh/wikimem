import Anthropic from '@anthropic-ai/sdk';
import type { LLMProvider, LLMMessage, LLMResponse, LLMOptions } from './types.js';

/** Thinking is paid from max_tokens, so it gets room of its own on top of the room for the text */
export const THINKING_ROOM = 8000;

/** The model that is used when none is set */
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-6';

/** Anthropic has no model of this name: a setting to correct, not a failure that another provider should make up for */
export class ModelNotFoundError extends Error {}

/** The same error in words that say what to do, or as it is when there are no such words */
export function explainClaudeError(error: unknown, model: string): unknown {
  if (!(error instanceof Error)) return error;
  if (error instanceof Anthropic.NotFoundError) {
    return new ModelNotFoundError(
      `Anthropic has no model "${model}" for this key. It may be retired, or the name may be misspelled.\n` +
      `The current one is ${DEFAULT_CLAUDE_MODEL}. To use it, set it in Settings → Models, or in config.yaml:  model: ${DEFAULT_CLAUDE_MODEL}`,
    );
  }
  // The SDK puts the HTTP status first; the rest can hold any digits, such as token counts
  if (error.message.startsWith('401 ') || error.message.includes('authentication')) {
    return new Error(
      'Anthropic API key is invalid or expired.\n' +
      'Check your key at: https://console.anthropic.com/settings/keys',
    );
  }
  if (error.message.startsWith('429 ')) {
    return new Error(
      'Anthropic rate limit exceeded. Wait a moment and try again.\n' +
      'Check your usage at: https://console.anthropic.com',
    );
  }
  if (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
    return new Error(
      'Network error: could not reach Anthropic API.\n' +
      'Check your internet connection and try again.',
    );
  }
  return error;
}

/** A declined request comes back as a success, perhaps with half an answer: only the stop reason tells */
export function checkAnswered(stopReason: string | null): void {
  if (stopReason === 'refusal' || stopReason === 'schema_enforcement_failed') {
    throw new Error(`Claude stopped without an answer (stop reason: ${stopReason}).`);
  }
}

export class ClaudeProvider implements LLMProvider {
  name = 'claude';
  private client: Anthropic;
  private defaultModel: string;
  private readonly resolvedApiKey: string | undefined;

  constructor(model?: string, apiKey?: string) {
    this.resolvedApiKey = apiKey ?? process.env['ANTHROPIC_API_KEY'];
    this.client = new Anthropic({
      apiKey: this.resolvedApiKey,
    });
    this.defaultModel = model ?? DEFAULT_CLAUDE_MODEL;
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    if (!this.resolvedApiKey) {
      throw new Error(
        'Anthropic API key not found.\n' +
        'Set it via:  export ANTHROPIC_API_KEY=sk-ant-...\n' +
        'Or add to config.yaml:  api_key: sk-ant-...\n' +
        'Get a key at: https://console.anthropic.com/settings/keys',
      );
    }

    const systemMessages = messages.filter((m) => m.role === 'system');
    const nonSystemMessages = messages.filter((m) => m.role !== 'system');

    const systemPrompt = options?.systemPrompt
      ?? systemMessages.map((m) => m.content).join('\n\n')
      ?? undefined;

    const model = options?.model ?? this.defaultModel;
    try {
      const response = await this.client.messages.create({
        model,
        max_tokens: (options?.maxTokens ?? 4096) + THINKING_ROOM,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: nonSystemMessages.map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        })),
      });

      checkAnswered(response.stop_reason);

      const content = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('');

      return {
        content,
        model: response.model,
        tokensUsed: {
          input: response.usage.input_tokens,
          output: response.usage.output_tokens,
        },
        cutOff: response.stop_reason === 'max_tokens',
      };
    } catch (error: unknown) {
      throw explainClaudeError(error, model);
    }
  }

  async isAvailable(): Promise<boolean> {
    return !!this.resolvedApiKey;
  }
}
