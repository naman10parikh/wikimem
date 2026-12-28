import Anthropic from '@anthropic-ai/sdk';
import type { LLMProvider, LLMMessage, LLMResponse, LLMOptions } from './types.js';

/** Thinking is paid from max_tokens, so it gets room of its own on top of the room for the text */
export const THINKING_ROOM = 8000;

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
    this.defaultModel = model ?? 'claude-sonnet-5-6';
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

    try {
      const response = await this.client.messages.create({
        model: options?.model ?? this.defaultModel,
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
      if (error instanceof Error) {
        // The SDK puts the HTTP status first; the rest can hold any digits, such as token counts
        if (error.message.startsWith('401 ') || error.message.includes('authentication')) {
          throw new Error(
            'Anthropic API key is invalid or expired.\n' +
            'Check your key at: https://console.anthropic.com/settings/keys',
          );
        }
        if (error.message.startsWith('429 ')) {
          throw new Error(
            'Anthropic rate limit exceeded. Wait a moment and try again.\n' +
            'Check your usage at: https://console.anthropic.com',
          );
        }
        if (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
          throw new Error(
            'Network error: could not reach Anthropic API.\n' +
            'Check your internet connection and try again.',
          );
        }
      }
      throw error;
    }
  }

  async isAvailable(): Promise<boolean> {
    return !!this.resolvedApiKey;
  }
}
