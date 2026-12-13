/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { JsonSchema, toGeminiSchema } from '../schema.ts';

export type AiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export interface AdapterCallInput {
  apiKey: string;
  baseUrl?: string;
  modelId: string;
  parts: AiPart[];
  schema: JsonSchema;
  timeoutMs: number;
  providerId?: string;
}

export interface AdapterCallOutput {
  rawText: string;
  promptTokens: number;
  completionTokens: number;
}

export async function callGeminiAdapter(input: AdapterCallInput): Promise<AdapterCallOutput> {
  const ai = new GoogleGenAI({
    apiKey: input.apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });

  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(
      () => reject(new Error(`Gemini request timeout after ${Math.round(input.timeoutMs / 1000)}s`)),
      input.timeoutMs
    )
  );

  const callPromise = ai.models.generateContent({
    model: input.modelId,
    contents: { parts: input.parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: toGeminiSchema(input.schema),
      ...(input.modelId === 'gemini-4-hydrogen'
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    },
  });

  const response = await Promise.race([callPromise, timeoutPromise]);
  const text = (response as { text?: string })?.text;
  if (!text) {
    throw new Error(`Gemini model ${input.modelId} returned an empty response.`);
  }

  const usage = (response as {
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  }).usageMetadata;

  return {
    rawText: text,
    promptTokens: Number(usage?.promptTokenCount || 0),
    completionTokens: Number(usage?.candidatesTokenCount || 0),
  };
}
