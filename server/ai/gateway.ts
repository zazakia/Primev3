/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AiPart, callGeminiAdapter } from './adapters/gemini.ts';
import { callAnthropicAdapter } from './adapters/anthropic.ts';
import { callOpenAiCompatibleAdapter } from './adapters/openaiCompatible.ts';
import { computeTokenCost, findModelPricing, TokenCostBreakdown } from './pricing.ts';
import { loadProviders, ProviderConfig } from './providers.ts';
import { JsonSchema, parseModelJsonOutput } from './schema.ts';

export type AiTask = 'scan_customer' | 'scan_check' | 'parse_document' | 'email_po';

export interface GenerateJsonRequest {
  task: AiTask;
  parts: AiPart[];
  schema: JsonSchema;
  env: Record<string, string | undefined>;
  preferredChain?: string;
  timeoutMs?: number;
}

export interface GenerateJsonResult {
  json: unknown;
  providerId: string;
  modelUsed: string;
  usage: TokenCostBreakdown;
  latencyMs: number;
  fallbackUsed: boolean;
  attemptedModels: string[];
}

export class AiGatewayError extends Error {
  statusCode: number;
  quotaExceeded: boolean;
  invalidMedia: boolean;
  attemptedModels: string[];

  constructor(
    message: string,
    options: {
      statusCode?: number;
      quotaExceeded?: boolean;
      invalidMedia?: boolean;
      attemptedModels?: string[];
    } = {}
  ) {
    super(message);
    this.name = 'AiGatewayError';
    this.statusCode = options.statusCode ?? 502;
    this.quotaExceeded = Boolean(options.quotaExceeded);
    this.invalidMedia = Boolean(options.invalidMedia);
    this.attemptedModels = options.attemptedModels ?? [];
  }
}

const DEFAULT_TASK_CHAINS: Record<AiTask, string> = {
  parse_document: 'gemini:gemini-3.1-flash-lite,gemini:gemini-4-hydrogen',
  email_po: 'gemini:gemini-3.1-flash-lite,gemini:gemini-4-hydrogen',
  scan_check: 'gemini:gemini-4-hydrogen,gemini:gemini-3.1-flash-lite',
  scan_customer: 'gemini:gemini-4-hydrogen,gemini:gemini-3.1-flash-lite',
};

const TASK_ENV_KEYS: Record<AiTask, string> = {
  parse_document: 'AI_CHAIN_PARSE_DOCUMENT',
  email_po: 'AI_CHAIN_EMAIL_PO',
  scan_check: 'AI_CHAIN_SCAN_CHECK',
  scan_customer: 'AI_CHAIN_SCAN_CUSTOMER',
};

const modelCooldownUntil = new Map<string, number>();

export function clearAiGatewayCooldowns(): void {
  modelCooldownUntil.clear();
}

export function isQuotaErrorMsg(msg: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota\s*exceeded|rate.?limit/i.test(msg);
}

export function isInvalidMediaErrorMsg(msg: string): boolean {
  return /INVALID_ARGUMENT|empty,\s*corrupted,\s*or\s*malformed|Unable to process input|Request contains an invalid argument/i.test(
    msg
  );
}

export function parseRetryCooldownMs(msg: string): number {
  const secMatch =
    msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i) ||
    msg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const parsedSec = Math.ceil(Number(secMatch[1]));
    if (Number.isFinite(parsedSec) && parsedSec > 0) {
      return Math.min(30 * 60 * 1000, Math.max(60 * 1000, parsedSec * 1000));
    }
  }
  return 15 * 60 * 1000;
}

export function parseChainEntries(rawChain: string): Array<{ providerId: string; modelId: string }> {
  return String(rawChain || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((entry) => {
      const colonIdx = entry.indexOf(':');
      if (colonIdx === -1) {
        return { providerId: 'gemini', modelId: entry };
      }
      return {
        providerId: entry.slice(0, colonIdx).trim().toLowerCase(),
        modelId: entry.slice(colonIdx + 1).trim(),
      };
    })
    .filter((e) => Boolean(e.providerId && e.modelId));
}

function supportsMediaParts(
  providerId: string,
  modelId: string,
  hasImage: boolean,
  hasPdf: boolean,
  textOnlyEnvSet: Set<string>
): boolean {
  if (!hasImage && !hasPdf) return true;
  if (textOnlyEnvSet.has(modelId.toLowerCase())) return false;

  const catalog = findModelPricing(providerId, modelId);
  if (catalog) {
    if (hasPdf && !catalog.supportsPdf) return false;
    if (hasImage && !catalog.supportsVision) return false;
  }

  // Known text-only models even if not in catalog
  if (/deepseek-(chat|reasoner)|qwen-plus|glm-4-plus/i.test(modelId) && !/vl|vision/i.test(modelId)) {
    return false;
  }
  return true;
}

async function invokeProvider(
  provider: ProviderConfig,
  modelId: string,
  parts: AiPart[],
  schema: JsonSchema,
  timeoutMs: number
) {
  const input = {
    apiKey: provider.apiKey,
    baseUrl: provider.baseUrl,
    modelId,
    parts,
    schema,
    timeoutMs,
    providerId: provider.id,
  };

  if (provider.kind === 'gemini') return callGeminiAdapter(input);
  if (provider.kind === 'anthropic') return callAnthropicAdapter(input);
  return callOpenAiCompatibleAdapter(input);
}

/**
 * Executes a structured JSON AI request across the configured provider/model fallback chain.
 */
export async function generateJson(req: GenerateJsonRequest): Promise<GenerateJsonResult> {
  const providers = loadProviders(req.env);
  const envChain = req.env[TASK_ENV_KEYS[req.task]]?.trim();
  const defaultChain = DEFAULT_TASK_CHAINS[req.task];

  // Merge preferredChain (from UI/Firestore) -> envChain -> defaultChain as fallback safety net
  const rawChainParts = [req.preferredChain, envChain, defaultChain].filter(Boolean).join(',');
  const seenSpecs = new Set<string>();
  const chain = parseChainEntries(rawChainParts).filter((entry) => {
    const key = `${entry.providerId}:${entry.modelId}`;
    if (seenSpecs.has(key)) return false;
    seenSpecs.add(key);
    return true;
  });

  const hasPdf = req.parts.some(
    (p) => 'inlineData' in p && p.inlineData.mimeType === 'application/pdf'
  );
  const hasImage = req.parts.some(
    (p) => 'inlineData' in p && p.inlineData.mimeType !== 'application/pdf'
  );
  const textOnlyEnvSet = new Set(
    String(req.env.AI_TEXT_ONLY_MODELS || 'deepseek-chat,deepseek-reasoner')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  const attemptedModels: string[] = [];
  let lastErrorMessage = '';
  let anyProviderAvailable = false;
  let allQuotaExhausted = true;

  for (const candidate of chain) {
    const provider = providers.get(candidate.providerId);
    if (!provider) continue;
    anyProviderAvailable = true;

    if (!supportsMediaParts(candidate.providerId, candidate.modelId, hasImage, hasPdf, textOnlyEnvSet)) {
      continue;
    }

    const spec = `${candidate.providerId}:${candidate.modelId}`;
    const cooldownEnd = modelCooldownUntil.get(spec) || 0;
    if (Date.now() < cooldownEnd) {
      lastErrorMessage = `Model ${spec} is in quota cooldown.`;
      continue;
    }

    attemptedModels.push(spec);
    const timeoutMs =
      req.timeoutMs ?? (candidate.modelId.includes('flash-lite') ? 18000 : 25000);
    const startedAt = Date.now();

    try {
      const out = await invokeProvider(provider, candidate.modelId, req.parts, req.schema, timeoutMs);
      const parsed = parseModelJsonOutput(out.rawText);
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const usage = computeTokenCost(
        candidate.providerId,
        candidate.modelId,
        out.promptTokens,
        out.completionTokens
      );

      return {
        json: parsed,
        providerId: candidate.providerId,
        modelUsed: candidate.modelId,
        usage,
        latencyMs,
        fallbackUsed: attemptedModels.length > 1,
        attemptedModels,
      };
    } catch (err: unknown) {
      lastErrorMessage = err instanceof Error ? err.message : String(err);

      if (isInvalidMediaErrorMsg(lastErrorMessage)) {
        throw new AiGatewayError(lastErrorMessage, {
          statusCode: 400,
          invalidMedia: true,
          attemptedModels,
        });
      }

      if (isQuotaErrorMsg(lastErrorMessage)) {
        modelCooldownUntil.set(spec, Date.now() + parseRetryCooldownMs(lastErrorMessage));
      } else {
        allQuotaExhausted = false;
      }
    }
  }

  if (!anyProviderAvailable) {
    throw new AiGatewayError(
      'No AI provider API key is configured on the server for this task. Configure GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENROUTER_API_KEY, or another provider key.',
      { statusCode: 503, attemptedModels }
    );
  }

  if (allQuotaExhausted && attemptedModels.length > 0) {
    throw new AiGatewayError(
      'AI provider quota/rate limit was reached. Switch model in Team & Governance > AI Routing or retry later.',
      { statusCode: 429, quotaExceeded: true, attemptedModels }
    );
  }

  throw new AiGatewayError(
    lastErrorMessage || 'No compatible AI model could process this document.',
    { statusCode: 502, attemptedModels }
  );
}
