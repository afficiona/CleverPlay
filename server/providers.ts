// The two AI providers behind every AI feature: Claude (cloud, needs ANTHROPIC_API_KEY)
// and Ollama (local, free). Each call asks for JSON that matches a schema and returns the
// parsed reply. The caller checks the reply again with zod before using it.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { ZodType } from 'zod';

const CLAUDE_MODEL = 'claude-opus-5-5';

/** Which AI answers, and how to reach it. Read from the environment by the Vite config. */
export interface AiSettings {
  provider: 'claude' | 'ollama';
  anthropicApiKey?: string;
  ollamaUrl: string;
  ollamaModel: string;
}

export interface AskRequest {
  system: string;
  user: string;
  /** zod schema, used for Claude's structured output. */
  schema: ZodType;
  /** The same shape as plain JSON Schema, used for Ollama's `format` option. */
  jsonSchema: object;
  maxTokens: number;
}

/** Test seam: anything that answers an AskRequest with parsed JSON can stand in for a provider. */
export type Ask = (req: AskRequest) => Promise<unknown>;

/** Asks the configured provider. Throws on network or API errors; the caller decides what to say. */
export async function askModel(settings: AiSettings, req: AskRequest, client?: Anthropic): Promise<unknown> {
  if (settings.provider === 'claude') {
    const anthropic = client ?? new Anthropic({ apiKey: settings.anthropicApiKey });
    const response = await anthropic.messages.parse({
      model: CLAUDE_MODEL,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
      output_config: { format: zodOutputFormat(req.schema) },
    });
    return response.parsed_output;
  }

  const res = await fetch(`${settings.ollamaUrl.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.ollamaModel,
      stream: false,
      format: req.jsonSchema,
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama returned ${res.status}`);
  const data = (await res.json()) as { message?: { content?: string } };
  try {
    return JSON.parse(data.message?.content ?? '');
  } catch {
    return null;
  }
}
