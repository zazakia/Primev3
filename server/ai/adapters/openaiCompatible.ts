/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AdapterCallInput, AdapterCallOutput } from './gemini.ts';

function buildOpenAiContent(
  input: AdapterCallInput,
  includeSchemaInstruction: boolean
): Array<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = [];

  for (const part of input.parts) {
    if ('text' in part) {
      content.push({ type: 'text', text: part.text });
    } else {
      const { mimeType, data } = part.inlineData;
      if (mimeType === 'application/pdf' && input.providerId === 'openrouter') {
        content.push({
          type: 'file',
          file: {
            filename: 'document.pdf',
            file_data: `data:application/pdf;base64,${data}`,
          },
        });
      } else {
        content.push({
          type: 'image_url',
          image_url: { url: `data:${mimeType};base64,${data}` },
        });
      }
    }
  }

  if (includeSchemaInstruction) {
    content.push({
      type: 'text',
      text: `Return ONLY valid JSON matching this JSON Schema (no markdown):\n${JSON.stringify(input.schema)}`,
    });
  }

  return content;
}

async function postChatCompletion(
  baseUrl: string,
  apiKey: string,
  modelId: string,
  content: Array<Record<string, unknown>>,
  responseFormat: Record<string, unknown> | undefined,
  timeoutMs: number
): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  payload: {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const body: Record<string, unknown> = {
      model: modelId,
      temperature: 0,
      messages: [{ role: 'user', content }],
    };
    if (responseFormat) {
      body.response_format = responseFormat;
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify(body),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    return { ok: res.ok, status: res.status, statusText: res.statusText, payload };
  } finally {
    clearTimeout(timer);
  }
}

export async function callOpenAiCompatibleAdapter(
  input: AdapterCallInput
): Promise<AdapterCallOutput> {
  const baseUrl = (input.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');

  // Attempt 1: strict json_schema
  const attempt1 = await postChatCompletion(
    baseUrl,
    input.apiKey,
    input.modelId,
    buildOpenAiContent(input, false),
    {
      type: 'json_schema',
      json_schema: {
        name: 'prime_extraction',
        strict: false,
        schema: input.schema,
      },
    },
    input.timeoutMs
  );

  if (attempt1.ok) {
    const rawText = attempt1.payload.choices?.[0]?.message?.content || '';
    if (!rawText) {
      throw new Error(`Model ${input.modelId} returned an empty response.`);
    }
    return {
      rawText,
      promptTokens: Number(attempt1.payload.usage?.prompt_tokens || 0),
      completionTokens: Number(attempt1.payload.usage?.completion_tokens || 0),
    };
  }

  // Fallback for DeepSeek / older OpenAI-compatible servers that reject json_schema (400/422)
  if (attempt1.status === 400 || attempt1.status === 422) {
    const attempt2 = await postChatCompletion(
      baseUrl,
      input.apiKey,
      input.modelId,
      buildOpenAiContent(input, true),
      { type: 'json_object' },
      input.timeoutMs
    );

    if (attempt2.ok) {
      const rawText = attempt2.payload.choices?.[0]?.message?.content || '';
      if (!rawText) {
        throw new Error(`Model ${input.modelId} returned an empty response.`);
      }
      return {
        rawText,
        promptTokens: Number(attempt2.payload.usage?.prompt_tokens || 0),
        completionTokens: Number(attempt2.payload.usage?.completion_tokens || 0),
      };
    }

    throw new Error(
      `HTTP ${attempt2.status}: ${attempt2.payload?.error?.message || attempt2.statusText}`
    );
  }

  throw new Error(
    `HTTP ${attempt1.status}: ${attempt1.payload?.error?.message || attempt1.statusText}`
  );
}
