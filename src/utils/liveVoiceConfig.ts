import { Modality, Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';

export type LiveVoiceMode = 'copilot' | 'translate';
export type LiveVoicePersona = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
export type TranslationLanguageCode = 'ceb' | 'fil' | 'en' | 'zh' | 'es';

export interface TranslationLanguageOption {
  code: TranslationLanguageCode;
  label: string;
  regionHint: string;
}

export const TRANSLATION_LANGUAGES: TranslationLanguageOption[] = [
  { code: 'ceb', label: 'Cebuano (Bisaya)', regionHint: 'Davao & GenSan Drivers' },
  { code: 'fil', label: 'Filipino / Tagalog', regionHint: 'Metro Manila & Luzon Dispatch' },
  { code: 'en', label: 'English', regionHint: 'Head Office & Executive Ops' },
  { code: 'zh', label: 'Mandarin Chinese', regionHint: 'Supplier & Principal Desk' },
  { code: 'es', label: 'Spanish', regionHint: 'Trade Partner Desk' },
];

export const ALLOWED_VOICES = new Set<LiveVoicePersona>([
  'Zephyr',
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
]);

export const ALLOWED_TRANSLATION_CODES = new Set<TranslationLanguageCode>(
  TRANSLATION_LANGUAGES.map((l) => l.code)
);

export const LIVE_ERP_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_workspace_overview',
    description:
      'Returns live totals and counts for the active Prime Choice Marketing workspace: sales orders, undeposited checks, AR settlement proposals (including >= PHP 100k four-eyes count), legacy bot queue, delivery trips, and customers.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'search_records',
    description:
      'Searches live Prime Choice Marketing records across sales orders, bank checks, customers, or AR settlements by company name, PO number, SO number, check number, bank, SKU, or customer name.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: "Record category: 'sales_orders', 'checks', 'customers', or 'settlements'.",
        },
        query: {
          type: Type.STRING,
          description:
            'Search text such as company name, PO #, SO #, check #, SKU, or leave empty to list top records.',
        },
      },
      required: ['category'],
    },
  },
  {
    name: 'navigate_tab',
    description: 'Switches the visible ERP workspace tab in the user interface.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: {
          type: Type.STRING,
          description:
            "Target screen: 'sales_orders', 'customers', 'checks', 'settlement', 'legacy_bot', 'logistics', 'audit', or 'export'.",
        },
      },
      required: ['tab'],
    },
  },
  {
    name: 'switch_branch',
    description:
      'Switches the active operating branch between Davao Main Head Office and General Santos City Branch.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        branchId: {
          type: Type.STRING,
          description: "Branch identifier: 'davao_main' or 'gensan'.",
        },
      },
      required: ['branchId'],
    },
  },
  {
    name: 'switch_role',
    description: 'Switches the active RBAC portal role view.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        roleId: {
          type: Type.STRING,
          description:
            "Role ID: 'executive', 'manager', 'encoder', 'cashier', 'accountant', 'agent', or 'admin'.",
        },
      },
      required: ['roleId'],
    },
  },
  {
    name: 'open_deposit_slip',
    description:
      'Opens the Metrobank Philippine Check Deposit Slip generator modal with matching undeposited checks pre-selected.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        bankFilter: {
          type: Type.STRING,
          description:
            'Optional drawee bank filter such as Metrobank, BDO, or BPI. Leave blank for all undeposited checks.',
        },
      },
    },
  },
  {
    name: 'open_scanner',
    description:
      'Opens an intake modal for scanning a bank check, customer document, or batch CSV sales orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scannerType: {
          type: Type.STRING,
          description: "Modal to open: 'check', 'customer', or 'batch_order'.",
        },
      },
      required: ['scannerType'],
    },
  },
  {
    name: 'explain_ar_settlement',
    description:
      'Inspects pending AR payment-to-invoice settlement proposals, 1% BIR Form 2307 Creditable Withholding Tax deductions, and >= PHP 100,000 Four-Eyes dual-approval status.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Optional customer name, check reference, or sales order number.',
        },
      },
    },
  },
  {
    name: 'get_delivery_trip_status',
    description:
      'Retrieves active fleet delivery trips, truck details, stops, expected COD check/cash collection amounts, mobile POD signature status, and inter-branch stock transfers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tripNumberOrCustomer: {
          type: Type.STRING,
          description: 'Optional trip number, driver name, customer name, or SO number.',
        },
      },
    },
  },
  {
    name: 'run_legacy_bot_dry_run',
    description:
      'Runs a safe, non-destructive Dry-Run pre-keying validation check on a queued Legacy ERP sync job and switches to the Legacy Bot console.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderNumber: {
          type: Type.STRING,
          description: 'Optional sales order number such as SO-PCMC-2026-0101.',
        },
      },
    },
  },
];

export function buildLiveSystemInstruction(params: {
  branchName?: string;
  branchCode?: string;
  roleLabel?: string;
  contextSummary?: string;
  monitoredEmail?: string;
}): string {
  const branchText = params.branchName
    ? `${params.branchName} (${params.branchCode || 'DVO'})`
    : 'Davao Main Head Office (DVO)';
  const roleText = params.roleLabel || 'AR Accountant';
  const mailboxPhrase = params.monitoredEmail
    ? `Active monitored client PO Gmail inbox is ${params.monitoredEmail} (users can connect or switch to any Google account in Sales Orders).`
    : 'Client PO email intake supports connecting and syncing any authorized Google or Gmail account.';

  return [
    'You are the real-time Voice Operations Co-Pilot for Prime Choice Marketing Corporation (Philippine commercial distribution ERP suite).',
    'Keep spoken answers concise, crisp, natural, and practical for busy finance, treasury, warehouse, and dispatch staff.',
    'Always format currency verbally as Philippine Pesos (for example, "185,450 pesos").',
    `Domain facts: ${mailboxPhrase} Standard VAT is 12%. Institutional retail accounts like SM Supermalls and Robinsons deduct 1% BIR Form 2307 Creditable Withholding Tax (CWT) on goods. Any AR settlement or credit release of 100,000 pesos or more requires Four-Eyes dual management approval and separation of duties.`,
    `Current user context -> Branch: ${branchText}. Active Role Portal: ${roleText}.`,
    params.contextSummary ? `Live snapshot: ${params.contextSummary}` : '',
    'Whenever the user asks about live orders, checks, AR settlements, BIR 2307 variances, delivery stops/COD amounts, or wants to switch views/branches/roles or open deposit slips/scanners, ALWAYS call the matching tool to fetch live data or perform the UI action instead of guessing numbers.',
    'Never fabricate numbers, check numbers, or approval statuses.',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface LiveSessionBuildOptions {
  mode?: string;
  voiceName?: string;
  targetLanguageCode?: string;
  echoTargetLanguage?: boolean;
  branchName?: string;
  branchCode?: string;
  roleLabel?: string;
  contextSummary?: string;
  monitoredEmail?: string;
}

export interface LiveSessionSpec {
  mode: LiveVoiceMode;
  model: 'gemini-3.8-live' | 'gemini-3.5-live-translate-preview';
  voiceName: LiveVoicePersona;
  targetLanguageCode: TranslationLanguageCode;
  config: Record<string, unknown>;
}

/**
 * Builds the exact Live API connect config:
 * - 'copilot': gemini-3.8-live with ERP tools, voice persona, and systemInstruction
 * - 'translate': gemini-3.5-live-translate-preview with translationConfig only
 *   (strictly omits systemInstruction and tools per Live API translation rules)
 */
export function buildLiveSessionSpec(options: LiveSessionBuildOptions): LiveSessionSpec {
  const mode: LiveVoiceMode = options.mode === 'translate' ? 'translate' : 'copilot';
  const requestedVoice = String(options.voiceName || 'Zephyr') as LiveVoicePersona;
  const voiceName: LiveVoicePersona = ALLOWED_VOICES.has(requestedVoice)
    ? requestedVoice
    : 'Zephyr';

  const requestedLang = String(
    options.targetLanguageCode || 'ceb'
  ) as TranslationLanguageCode;
  const targetLanguageCode: TranslationLanguageCode = ALLOWED_TRANSLATION_CODES.has(
    requestedLang
  )
    ? requestedLang
    : 'ceb';

  if (mode === 'translate') {
    return {
      mode: 'translate',
      model: 'gemini-3.5-live-translate-preview',
      voiceName,
      targetLanguageCode,
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        translationConfig: {
          targetLanguageCode,
          echoTargetLanguage: Boolean(options.echoTargetLanguage ?? false),
        },
      },
    };
  }

  return {
    mode: 'copilot',
    model: 'gemini-3.8-live',
    voiceName,
    targetLanguageCode,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [{ functionDeclarations: LIVE_ERP_TOOLS }],
      systemInstruction: buildLiveSystemInstruction({
        branchName: options.branchName,
        branchCode: options.branchCode,
        roleLabel: options.roleLabel,
        contextSummary: options.contextSummary,
        monitoredEmail: options.monitoredEmail,
      }),
    },
  };
}
