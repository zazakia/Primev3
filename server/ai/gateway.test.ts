/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiGatewayError,
  clearAiGatewayCooldowns,
  generateJson,
  parseChainEntries,
} from './gateway.ts';
import { computeTokenCost } from './pricing.ts';
import { listProviderStatus, loadProviders } from './providers.ts';
import { parseModelJsonOutput, toGeminiSchema } from './schema.ts';

async function withMockedFetch(
  mockImpl: typeof fetch,
  fn: () => Promise<void>
): Promise<void> {
  const original = globalThis.fetch;
  globalThis.fetch = mockImpl;
  try {
    await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test('loadProviders loads built-in US/Chinese/OpenRouter providers and custom AI_PROVIDER_* entries', () => {
  const providers = loadProviders({
    GEMINI_API_KEY: 'gem-key',
    ANTHROPIC_API_KEY: 'ant-key',
    OPENROUTER_API_KEY: 'or-key',
    DEEPSEEK_API_KEY: 'ds-key',
    QWEN_API_KEY: 'qw-key',
    AI_PROVIDER_MYAGENT_BASE_URL: 'https://agent.example.com/v1/',
    AI_PROVIDER_MYAGENT_KEY: 'my-key',
    AI_PROVIDER_MYAGENT_REGION: 'other',
  });

  assert.equal(providers.get('gemini')?.kind, 'gemini');
  assert.equal(providers.get('anthropic')?.kind, 'anthropic');
  assert.equal(providers.get('openrouter')?.kind, 'openai');
  assert.equal(providers.get('deepseek')?.region, 'cn');
  assert.equal(providers.get('qwen')?.region, 'cn');
  assert.equal(providers.get('myagent')?.baseUrl, 'https://agent.example.com/v1');

  const statuses = listProviderStatus({ ANTHROPIC_API_KEY: 'ant-key' });
  assert.equal(statuses.find((s) => s.id === 'anthropic')?.configured, true);
  assert.equal(statuses.find((s) => s.id === 'deepseek')?.configured, false);
});

test('computeTokenCost calculates exact USD and PHP costs and handles unknown models', () => {
  const haikuCost = computeTokenCost('anthropic', 'claude-haiku-4-5-20251001', 1_000_000, 500_000, 58);
  assert.equal(haikuCost.pricingKnown, true);
  assert.equal(haikuCost.costUsd, 3.5);
  assert.equal(haikuCost.costPhp, 203);
  assert.equal(haikuCost.totalTokens, 1_500_000);

  const unknownCost = computeTokenCost('custom', 'brand-new-llm', 1000, 500);
  assert.equal(unknownCost.pricingKnown, false);
  assert.equal(unknownCost.costUsd, 0);
  assert.equal(unknownCost.totalTokens, 1500);
});

test('schema helpers convert lowercase JSON Schema to Gemini Type and strip markdown code fences', () => {
  const gem = toGeminiSchema({
    type: 'object',
    properties: {
      name: { type: 'string' },
      qty: { type: 'integer' },
    },
    required: ['name'],
  });
  assert.equal(gem.type, 'OBJECT');
  assert.deepEqual(
    parseModelJsonOutput('```json\n{"ok":true,"confidenceScore":94}\n```'),
    { ok: true, confidenceScore: 94 }
  );
  assert.deepEqual(parseChainEntries('anthropic:claude-haiku-4-5-20251001, deepseek-chat'), [
    { providerId: 'anthropic', modelId: 'claude-haiku-4-5-20251001' },
    { providerId: 'gemini', modelId: 'deepseek-chat' },
  ]);
});

test('generateJson calls Anthropic native Messages API (with PDF) and computes token cost', async () => {
  clearAiGatewayCooldowns();
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};

  await withMockedFetch(
    (async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'tool_use',
              name: 'emit_structured_json',
              input: { poNumber: 'PO-101', confidenceScore: 96 },
            },
          ],
          usage: { input_tokens: 2000, output_tokens: 400 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'parse_document',
        preferredChain: 'anthropic:claude-haiku-4-5-20251001',
        parts: [
          { inlineData: { mimeType: 'application/pdf', data: 'JVBERi0xLjQ=' } },
          { text: 'Extract PO' },
        ],
        schema: {
          type: 'object',
          properties: { poNumber: { type: 'string' }, confidenceScore: { type: 'integer' } },
        },
        env: { ANTHROPIC_API_KEY: 'test-ant-key' },
      });

      assert.equal(capturedUrl, 'https://api.anthropic.com/v1/messages');
      assert.equal(capturedBody.model, 'claude-haiku-4-5-20251001');
      assert.equal(res.providerId, 'anthropic');
      assert.equal(res.modelUsed, 'claude-haiku-4-5-20251001');
      assert.deepEqual(res.json, { poNumber: 'PO-101', confidenceScore: 96 });
      assert.equal(res.usage.promptTokens, 2000);
      assert.equal(res.usage.completionTokens, 400);
      assert.ok(res.usage.costPhp > 0);
    }
  );
});

test('generateJson skips text-only models for image jobs and retries json_schema -> json_object on DeepSeek/OpenAI', async () => {
  clearAiGatewayCooldowns();
  const requestedModels: string[] = [];
  const requestedFormats: string[] = [];

  await withMockedFetch(
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as {
        model: string;
        response_format?: { type: string };
      };
      requestedModels.push(body.model);
      requestedFormats.push(body.response_format?.type || 'none');

      // First call with json_schema returns 400 -> adapter retries with json_object
      if (body.response_format?.type === 'json_schema') {
        return new Response(JSON.stringify({ error: { message: 'json_schema unsupported' } }), {
          status: 400,
        });
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"poNumber":"PO-QWEN-1","confidenceScore":91}' } }],
          usage: { prompt_tokens: 1000, completion_tokens: 200 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'parse_document',
        preferredChain: 'deepseek:deepseek-chat,qwen:qwen-vl-max',
        parts: [
          { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } },
          { text: 'Extract PO' },
        ],
        schema: {
          type: 'object',
          properties: { poNumber: { type: 'string' }, confidenceScore: { type: 'integer' } },
        },
        env: {
          DEEPSEEK_API_KEY: 'ds-key',
          QWEN_API_KEY: 'qw-key',
        },
      });

      // deepseek-chat is text-only so it was skipped for image input; qwen-vl-max ran
      assert.deepEqual(requestedModels, ['qwen-vl-max', 'qwen-vl-max']);
      assert.deepEqual(requestedFormats, ['json_schema', 'json_object']);
      assert.equal(res.providerId, 'qwen');
      assert.equal(res.modelUsed, 'qwen-vl-max');
    }
  );
});

test('generateJson falls back on 429 rate limit to next provider and throws 503 when no keys configured', async () => {
  clearAiGatewayCooldowns();

  await assert.rejects(
    () =>
      generateJson({
        task: 'parse_document',
        parts: [{ text: 'hello' }],
        schema: { type: 'object', properties: {} },
        env: {},
      }),
    (err: unknown) => err instanceof AiGatewayError && err.statusCode === 503
  );

  await withMockedFetch(
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      if (body.model === 'deepseek-chat') {
        return new Response(JSON.stringify({ error: { message: '429 rate limit' } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 50, completion_tokens: 10 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'parse_document',
        preferredChain: 'deepseek:deepseek-chat,openrouter:anthropic/claude-haiku-4.5',
        parts: [{ text: 'Extract' }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: {
          DEEPSEEK_API_KEY: 'ds-key',
          OPENROUTER_API_KEY: 'or-key',
        },
      });

      assert.equal(res.providerId, 'openrouter');
      assert.equal(res.fallbackUsed, true);
      assert.deepEqual(res.attemptedModels, [
        'deepseek:deepseek-chat',
        'openrouter:anthropic/claude-haiku-4.5',
      ]);
    }
  );
});

test('generateJson reuses 429 cooldown across calls and aborts immediately on INVALID_ARGUMENT media errors', async () => {
  clearAiGatewayCooldowns();
  const seenModels: string[] = [];

  await withMockedFetch(
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      seenModels.push(body.model);
      if (body.model === 'deepseek-chat') {
        return new Response(JSON.stringify({ error: { message: '429 rate limit' } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      // First call hits 429 on deepseek-chat and falls back to qwen-plus
      await generateJson({
        task: 'parse_document',
        preferredChain: 'deepseek:deepseek-chat,qwen:qwen-plus',
        parts: [{ text: 'Extract' }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: { DEEPSEEK_API_KEY: 'ds', QWEN_API_KEY: 'qw' },
      });
      // Second call skips cooled-down deepseek-chat immediately
      await generateJson({
        task: 'parse_document',
        preferredChain: 'deepseek:deepseek-chat,qwen:qwen-plus',
        parts: [{ text: 'Extract 2' }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: { DEEPSEEK_API_KEY: 'ds', QWEN_API_KEY: 'qw' },
      });

      assert.deepEqual(seenModels, ['deepseek-chat', 'qwen-plus', 'qwen-plus']);
    }
  );

  // INVALID_ARGUMENT must fail fast (statusCode 400, invalidMedia true) without trying fallback
  clearAiGatewayCooldowns();
  let callsOnInvalid = 0;
  await withMockedFetch(
    (async () => {
      callsOnInvalid++;
      return new Response(
        JSON.stringify({ error: { message: 'INVALID_ARGUMENT: Unable to process input' } }),
        { status: 400 }
      );
    }) as typeof fetch,
    async () => {
      await assert.rejects(
        () =>
          generateJson({
            task: 'scan_check',
            preferredChain: 'anthropic:claude-haiku-4-5-20251001,openai:gpt-4o-mini',
            parts: [{ text: 'bad media' }],
            schema: { type: 'object', properties: {} },
            env: { ANTHROPIC_API_KEY: 'ak', OPENAI_API_KEY: 'ok' },
          }),
        (err: unknown) =>
          err instanceof AiGatewayError && err.statusCode === 400 && err.invalidMedia === true
      );
      assert.equal(callsOnInvalid, 1);
    }
  );
});

test('generateJson handles Anthropic images/errors, OpenRouter PDFs, Ollama no-key, env chains, and invalid JSON fallback', async () => {
  clearAiGatewayCooldowns();

  // 1. Ollama local (no Authorization header) + AI_CHAIN_EMAIL_PO env var + non-JSON fallback
  const authHeadersSeen: Array<string | undefined> = [];
  await withMockedFetch(
    (async (_url, init) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      authHeadersSeen.push(headers.Authorization);
      const body = JSON.parse(String(init?.body || '{}')) as { model: string };
      if (body.model === 'qwen2.5:14b') {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'not valid json {' } }] }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 40, completion_tokens: 15 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'email_po',
        parts: [{ text: 'PO body' }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: {
          OLLAMA_ENABLED: 'true',
          OPENAI_API_KEY: 'ok-key',
          AI_CHAIN_EMAIL_PO: 'ollama:qwen2.5:14b,openai:gpt-4o-mini',
        },
      });
      assert.equal(authHeadersSeen[0], undefined);
      assert.equal(authHeadersSeen[1], 'Bearer ok-key');
      assert.equal(res.providerId, 'openai');
      assert.equal(res.fallbackUsed, true);
    }
  );

  // 2. OpenRouter PDF sends file block + Anthropic image sends image block
  let openRouterContent: Array<Record<string, unknown>> = [];
  await withMockedFetch(
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as {
        messages: Array<{ content: Array<Record<string, unknown>> }>;
      };
      openRouterContent = body.messages[0].content;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'parse_document',
        preferredChain: 'openrouter:anthropic/claude-haiku-4.5',
        parts: [{ inlineData: { mimeType: 'application/pdf', data: 'JVBERi0=' } }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: { OPENROUTER_API_KEY: 'or-key' },
      });
      assert.equal(res.providerId, 'openrouter');
      assert.equal(openRouterContent[0].type, 'file');
    }
  );

  let anthropicContent: Array<Record<string, unknown>> = [];
  await withMockedFetch(
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as {
        messages: Array<{ content: Array<Record<string, unknown>> }>;
      };
      anthropicContent = body.messages[0].content;
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: '```json\n{"ok":true}\n```' }],
          usage: { input_tokens: 80, output_tokens: 10 },
        }),
        { status: 200 }
      );
    }) as typeof fetch,
    async () => {
      const res = await generateJson({
        task: 'scan_customer',
        preferredChain: 'anthropic:claude-haiku-4-5-20251001',
        parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw==' } }],
        schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        env: { ANTHROPIC_API_KEY: 'ak-key' },
      });
      assert.equal(res.providerId, 'anthropic');
      assert.equal(anthropicContent[0].type, 'image');
      assert.deepEqual(res.json, { ok: true });
    }
  );
});
