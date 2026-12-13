/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AiModelCatalogEntry {
  spec: string; // e.g. "anthropic:claude-haiku-4-5-20251001" or "openrouter:deepseek/deepseek-chat"
  providerId: string;
  modelId: string;
  label: string;
  region: 'us' | 'cn' | 'local' | 'other';
  supportsVision: boolean;
  supportsPdf: boolean;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  notes?: string;
}

export const DEFAULT_USD_TO_PHP = 58;

export const AI_MODEL_CATALOG: AiModelCatalogEntry[] = [
  // ── US Providers ──────────────────────────────────────────────────────────
  {
    spec: 'anthropic:claude-haiku-4-5-20251001',
    providerId: 'anthropic',
    modelId: 'claude-haiku-4-5-20251001',
    label: 'Claude Haiku 4.5 (Anthropic Native)',
    region: 'us',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 1.0,
    outputPerMillionUsd: 5.0,
    notes: 'Native Messages API — full PDF + image + tool-schema support',
  },
  {
    spec: 'anthropic:claude-3-5-haiku-latest',
    providerId: 'anthropic',
    modelId: 'claude-3-5-haiku-latest',
    label: 'Claude 3.5 Haiku (Anthropic Native)',
    region: 'us',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 0.8,
    outputPerMillionUsd: 4.0,
  },
  {
    spec: 'gemini:gemini-3.1-flash-lite',
    providerId: 'gemini',
    modelId: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite (Google)',
    region: 'us',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 0.25,
    outputPerMillionUsd: 1.5,
    notes: 'Fast, low-cost multimodal + PDF',
  },
  {
    spec: 'gemini:gemini-4-hydrogen',
    providerId: 'gemini',
    modelId: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (Google)',
    region: 'us',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 0.75,
    outputPerMillionUsd: 3.75,
    notes: 'High accuracy OCR & complex reasoning',
  },
  {
    spec: 'openai:gpt-4o-mini',
    providerId: 'openai',
    modelId: 'gpt-4o-mini',
    label: 'GPT-4o mini (OpenAI)',
    region: 'us',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0.6,
  },
  {
    spec: 'openai:gpt-4.1-mini',
    providerId: 'openai',
    modelId: 'gpt-4.1-mini',
    label: 'GPT-4.1 mini (OpenAI)',
    region: 'us',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 1.6,
  },

  // ── OpenRouter Aggregator (300+ US & Chinese Models, 1 API Key) ──────────
  {
    spec: 'openrouter:anthropic/claude-haiku-4.5',
    providerId: 'openrouter',
    modelId: 'anthropic/claude-haiku-4.5',
    label: 'OpenRouter · Claude Haiku 4.5',
    region: 'other',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 1.0,
    outputPerMillionUsd: 5.0,
  },
  {
    spec: 'openrouter:google/gemini-2.5-flash',
    providerId: 'openrouter',
    modelId: 'google/gemini-2.5-flash',
    label: 'OpenRouter · Gemini 2.5 Flash',
    region: 'other',
    supportsVision: true,
    supportsPdf: true,
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
  },
  {
    spec: 'openrouter:deepseek/deepseek-chat',
    providerId: 'openrouter',
    modelId: 'deepseek/deepseek-chat',
    label: 'OpenRouter · DeepSeek V3',
    region: 'other',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.27,
    outputPerMillionUsd: 1.1,
  },
  {
    spec: 'openrouter:qwen/qwen2.5-vl-72b-instruct',
    providerId: 'openrouter',
    modelId: 'qwen/qwen2.5-vl-72b-instruct',
    label: 'OpenRouter · Qwen 2.5 VL 72B (Vision)',
    region: 'other',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 0.4,
  },

  // ── Chinese Providers (Direct APIs) ──────────────────────────────────────
  {
    spec: 'deepseek:deepseek-chat',
    providerId: 'deepseek',
    modelId: 'deepseek-chat',
    label: 'DeepSeek V3 Chat (Direct)',
    region: 'cn',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.27,
    outputPerMillionUsd: 1.1,
    notes: 'Ultra-low-cost text/CSV/email PO extraction',
  },
  {
    spec: 'deepseek:deepseek-reasoner',
    providerId: 'deepseek',
    modelId: 'deepseek-reasoner',
    label: 'DeepSeek R1 Reasoner (Direct)',
    region: 'cn',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.55,
    outputPerMillionUsd: 2.19,
  },
  {
    spec: 'qwen:qwen-vl-max',
    providerId: 'qwen',
    modelId: 'qwen-vl-max',
    label: 'Qwen-VL Max (Alibaba DashScope)',
    region: 'cn',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 1.2,
    notes: 'Strong Chinese + English receipt/table OCR',
  },
  {
    spec: 'qwen:qwen-plus',
    providerId: 'qwen',
    modelId: 'qwen-plus',
    label: 'Qwen Plus (Alibaba DashScope)',
    region: 'cn',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.4,
    outputPerMillionUsd: 1.2,
  },
  {
    spec: 'moonshot:kimi-k2-0711-preview',
    providerId: 'moonshot',
    modelId: 'kimi-k2-0711-preview',
    label: 'Kimi K2 (Moonshot AI)',
    region: 'cn',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.6,
    outputPerMillionUsd: 2.5,
  },
  {
    spec: 'moonshot:moonshot-v1-8k-vision-preview',
    providerId: 'moonshot',
    modelId: 'moonshot-v1-8k-vision-preview',
    label: 'Kimi Vision 8K (Moonshot AI)',
    region: 'cn',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 1.0,
    outputPerMillionUsd: 1.0,
  },
  {
    spec: 'zhipu:glm-4v-plus',
    providerId: 'zhipu',
    modelId: 'glm-4v-plus',
    label: 'GLM-4V Plus (Zhipu AI)',
    region: 'cn',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0.7,
    outputPerMillionUsd: 0.7,
  },
  {
    spec: 'zhipu:glm-4-plus',
    providerId: 'zhipu',
    modelId: 'glm-4-plus',
    label: 'GLM-4 Plus (Zhipu AI)',
    region: 'cn',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0.7,
    outputPerMillionUsd: 0.7,
  },

  // ── Local / Self-Hosted ──────────────────────────────────────────────────
  {
    spec: 'ollama:qwen2.5:14b',
    providerId: 'ollama',
    modelId: 'qwen2.5:14b',
    label: 'Ollama Local · Qwen 2.5 14B (₱0)',
    region: 'local',
    supportsVision: false,
    supportsPdf: false,
    inputPerMillionUsd: 0,
    outputPerMillionUsd: 0,
  },
  {
    spec: 'ollama:llama3.2-vision',
    providerId: 'ollama',
    modelId: 'llama3.2-vision',
    label: 'Ollama Local · Llama 3.2 Vision (₱0)',
    region: 'local',
    supportsVision: true,
    supportsPdf: false,
    inputPerMillionUsd: 0,
    outputPerMillionUsd: 0,
  },
];

export interface TokenCostBreakdown {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  costPhp: number;
  pricingKnown: boolean;
}

export function findModelPricing(
  providerId: string,
  modelId: string
): AiModelCatalogEntry | undefined {
  const spec = `${providerId}:${modelId}`.toLowerCase();
  const exact = AI_MODEL_CATALOG.find((m) => m.spec.toLowerCase() === spec);
  if (exact) return exact;
  return AI_MODEL_CATALOG.find(
    (m) => m.modelId.toLowerCase() === modelId.toLowerCase()
  );
}

/**
 * Computes token cost in USD and PHP using the catalog rate card.
 */
export function computeTokenCost(
  providerId: string,
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  usdToPhp = DEFAULT_USD_TO_PHP
): TokenCostBreakdown {
  const safePrompt = Math.max(0, Math.round(Number(promptTokens) || 0));
  const safeCompletion = Math.max(0, Math.round(Number(completionTokens) || 0));
  const totalTokens = safePrompt + safeCompletion;

  const entry = findModelPricing(providerId, modelId);
  if (!entry) {
    return {
      promptTokens: safePrompt,
      completionTokens: safeCompletion,
      totalTokens,
      costUsd: 0,
      costPhp: 0,
      pricingKnown: false,
    };
  }

  const rawUsd =
    (safePrompt / 1_000_000) * entry.inputPerMillionUsd +
    (safeCompletion / 1_000_000) * entry.outputPerMillionUsd;
  const costUsd = Math.round(rawUsd * 1_000_000) / 1_000_000;
  const costPhp = Math.round(rawUsd * usdToPhp * 10_000) / 10_000;

  return {
    promptTokens: safePrompt,
    completionTokens: safeCompletion,
    totalTokens,
    costUsd,
    costPhp,
    pricingKnown: true,
  };
}
