/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AdapterCallInput, AdapterCallOutput } from './gemini.ts';

export async function callAnthropicAdapter(input: AdapterCallInput): Promise<AdapterCallOutput> {
  const baseUrl = (input.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  const content: Array<Record<string, unknown>> = [];

  for (const part of input.parts) {
    if ('text' in part) {
      content.push({ type: 'text', text: part.text });
    } else {
      const { mimeType, data } = part.inlineData;
      if (mimeType === 'application/pdf') {
        content.push({
          type: 'document',
          source: {
            type: 'base64',
            media_type: 'application/pdf',
            data,
          },
        });
      } else {
        content.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: mimeType,
            data,
          },
        });
      }
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': input.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: input.modelId,
        max_tokens: 4096,
        tools: [
          {
            name: 'emit_structured_json',
            description: 'Return the extracted structured data matching the schema.',
            input_schema: input.schema,
          },
        ],
        tool_choice: { type: 'tool', name: 'emit_structured_json' },
        messages: [{ role: 'user', content }],
      }),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      error?: { message?: string; type?: string };
      content?: Array<{ type: string; input?: unknown; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    if (!res.ok) {
      throw new Error(
        `Anthropic HTTP ${res.status}: ${payload?.error?.message || res.statusText}`
      );
    }

    const toolBlock = payload.content?.find((b) => b.type === 'tool_use' && b.input !== undefined);
    const textBlock = payload.content?.find((b) => b.type === 'text' && b.text);
    const rawText = toolBlock
      ? JSON.stringify(toolBlock.input)
      : textBlock?.text || '';

    if (!rawText) {
      throw new Error(`Anthropic model ${input.modelId} returned no structured output.`);
    }

    return {
      rawText,
      promptTokens: Number(payload.usage?.input_tokens || 0),
      completionTokens: Number(payload.usage?.output_tokens || 0),
    };
  } finally {
    clearTimeout(timer);
  }
}
