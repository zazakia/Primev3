/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ProviderAdapterKind = 'gemini' | 'anthropic' | 'openai';
export type ProviderRegion = 'us' | 'cn' | 'local' | 'other';

export interface ProviderConfig {
  id: string;
  label: string;
  kind: ProviderAdapterKind;
  baseUrl?: string;
  apiKey: string;
  region: ProviderRegion;
  requiresKey: boolean;
}

interface ProviderPreset {
  id: string;
  label: string;
  kind: ProviderAdapterKind;
  baseUrl?: string;
  envKeyNames: string[];
  region: ProviderRegion;
  requiresKey: boolean;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'gemini',
    envKeyNames: ['GEMINI_API_KEY', 'AI_PROVIDER_GEMINI_KEY'],
    region: 'us',
    requiresKey: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude (Haiku / Sonnet)',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    envKeyNames: ['ANTHROPIC_API_KEY', 'AI_PROVIDER_ANTHROPIC_KEY'],
    region: 'us',
    requiresKey: true,
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    envKeyNames: ['OPENAI_API_KEY', 'AI_PROVIDER_OPENAI_KEY'],
    region: 'us',
    requiresKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (300+ US & CN Models)',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKeyNames: ['OPENROUTER_API_KEY', 'AI_PROVIDER_OPENROUTER_KEY'],
    region: 'other',
    requiresKey: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek (China)',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    envKeyNames: ['DEEPSEEK_API_KEY', 'AI_PROVIDER_DEEPSEEK_KEY'],
    region: 'cn',
    requiresKey: true,
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen (DashScope)',
    kind: 'openai',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    envKeyNames: ['QWEN_API_KEY', 'DASHSCOPE_API_KEY', 'AI_PROVIDER_QWEN_KEY'],
    region: 'cn',
    requiresKey: true,
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi (China)',
    kind: 'openai',
    baseUrl: 'https://api.moonshot.ai/v1',
    envKeyNames: ['MOONSHOT_API_KEY', 'AI_PROVIDER_MOONSHOT_KEY'],
    region: 'cn',
    requiresKey: true,
  },
  {
    id: 'zhipu',
    label: 'Zhipu GLM (China)',
    kind: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    envKeyNames: ['ZHIPU_API_KEY', 'AI_PROVIDER_ZHIPU_KEY'],
    region: 'cn',
    requiresKey: true,
  },
  {
    id: 'ollama',
    label: 'Ollama / Local OpenAI-Compatible',
    kind: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    envKeyNames: ['OLLAMA_API_KEY', 'AI_PROVIDER_OLLAMA_KEY'],
    region: 'local',
    requiresKey: false,
  },
];

function firstEnvValue(env: Record<string, string | undefined>, keys: string[]): string {
  for (const k of keys) {
    const val = env[k]?.trim();
    if (val) return val;
  }
  return '';
}

/**
 * Loads all built-in and custom `AI_PROVIDER_<ID>_*` providers from environment variables.
 */
export function loadProviders(
  env: Record<string, string | undefined>
): Map<string, ProviderConfig> {
  const map = new Map<string, ProviderConfig>();

  for (const preset of PROVIDER_PRESETS) {
    const upper = preset.id.toUpperCase();
    const overrideBaseUrl = env[`AI_PROVIDER_${upper}_BASE_URL`]?.trim();
    const apiKey = firstEnvValue(env, preset.envKeyNames);
    const enabled = preset.id === 'ollama'
      ? Boolean(overrideBaseUrl || env.OLLAMA_ENABLED === 'true' || apiKey)
      : Boolean(apiKey);

    if (enabled || !preset.requiresKey) {
      // Only register ollama when explicitly enabled or base url set so it doesn't fail unconfigured cloud deploys
      if (preset.id === 'ollama' && !enabled) continue;
      map.set(preset.id, {
        id: preset.id,
        label: preset.label,
        kind: preset.kind,
        baseUrl: overrideBaseUrl || preset.baseUrl,
        apiKey,
        region: preset.region,
        requiresKey: preset.requiresKey,
      });
    }
  }

  // Discover custom providers: AI_PROVIDER_<ID>_BASE_URL
  for (const [key, value] of Object.entries(env)) {
    const match = key.match(/^AI_PROVIDER_([A-Z0-9_]+)_BASE_URL$/);
    if (!match || !value?.trim()) continue;
    const id = match[1].toLowerCase();
    if (map.has(id)) continue;

    const apiKey = env[`AI_PROVIDER_${match[1]}_KEY`]?.trim() || '';
    const rawKind = (env[`AI_PROVIDER_${match[1]}_KIND`]?.trim() || 'openai').toLowerCase();
    const kind: ProviderAdapterKind =
      rawKind === 'anthropic' ? 'anthropic' : rawKind === 'gemini' ? 'gemini' : 'openai';
    const rawRegion = (env[`AI_PROVIDER_${match[1]}_REGION`]?.trim() || 'other').toLowerCase();
    const region: ProviderRegion =
      rawRegion === 'us' || rawRegion === 'cn' || rawRegion === 'local' ? rawRegion : 'other';

    map.set(id, {
      id,
      label: env[`AI_PROVIDER_${match[1]}_LABEL`]?.trim() || id,
      kind,
      baseUrl: value.trim().replace(/\/+$/, ''),
      apiKey,
      region,
      requiresKey: Boolean(apiKey),
    });
  }

  return map;
}

/**
 * Returns non-secret provider availability status for admin UI dropdowns.
 */
export function listProviderStatus(env: Record<string, string | undefined>): Array<{
  id: string;
  label: string;
  kind: ProviderAdapterKind;
  region: ProviderRegion;
  configured: boolean;
}> {
  const active = loadProviders(env);
  const rows = PROVIDER_PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    kind: p.kind,
    region: p.region,
    configured: active.has(p.id),
  }));

  for (const [id, cfg] of active.entries()) {
    if (!rows.some((r) => r.id === id)) {
      rows.push({
        id: cfg.id,
        label: cfg.label,
        kind: cfg.kind,
        region: cfg.region,
        configured: true,
      });
    }
  }
  return rows;
}
