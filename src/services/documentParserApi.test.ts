/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocumentUnified } from './documentParserApi';
import { SAMPLE_DOCUMENT_PRESETS } from '../utils/documentParserSamples';

async function withMockedFetch(
  mockImpl: typeof fetch,
  fn: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockImpl;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('parseDocumentUnified runs local_deterministic strategy without calling fetch', async () => {
  let fetchCalled = false;
  await withMockedFetch(
    (async () => {
      fetchCalled = true;
      throw new Error('fetch should not be called');
    }) as typeof fetch,
    async () => {
      const sample = SAMPLE_DOCUMENT_PRESETS[0];
      const result = await parseDocumentUnified({
        mode: 'auto',
        strategy: 'local_deterministic',
        fileName: sample.fileName,
        mimeType: sample.mimeType,
        rawText: sample.rawText,
        defaultBranch: 'davao_main',
      });

      assert.equal(fetchCalled, false);
      assert.equal(result.engineUsed, 'deterministic_local');
      assert.equal(result.documentType, 'purchase_order');
      assert.equal(result.purchaseOrder?.poNumber, 'PO-GMALL-2026-4418');
    }
  );
});

test('parseDocumentUnified throws when local_deterministic has no text content', async () => {
  await assert.rejects(
    () =>
      parseDocumentUnified({
        mode: 'auto',
        strategy: 'local_deterministic',
        fileName: 'scan.pdf',
        mimeType: 'application/pdf',
        rawText: '   ',
        defaultBranch: 'davao_main',
      }),
    /Instant Local Parser requires text/
  );
});

test('parseDocumentUnified routes auto_hybrid text-only without hint locally, and with hint or binary to /api/parse-document', async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  await withMockedFetch(
    (async (input, init) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({
          success: true,
          modelUsed: 'gemini-3.1-flash-lite',
          result: {
            documentType: 'purchase_order',
            confidenceScore: 95,
            purchaseOrder: {
              poNumber: 'PO-AI-101',
              clientCompany: 'AI Client Corp',
              lineItems: [
                { itemCode: 'SKU-1', description: 'Oil', quantity: 2, uom: 'cases', unitPrice: 1000 },
              ],
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
    async () => {
      // 1. Text-only without hint -> local
      const localRes = await parseDocumentUnified({
        mode: 'purchase_order',
        strategy: 'auto_hybrid',
        fileName: 'po.txt',
        mimeType: 'text/plain',
        rawText: SAMPLE_DOCUMENT_PRESETS[0].rawText,
        defaultBranch: 'davao_main',
      });
      assert.equal(localRes.engineUsed, 'deterministic_local');
      assert.equal(calls.length, 0);

      // 2. Text with clientFormatHint -> /api/parse-document
      const hintRes = await parseDocumentUnified({
        mode: 'purchase_order',
        strategy: 'auto_hybrid',
        fileName: 'po.txt',
        mimeType: 'text/plain',
        rawText: 'Custom PO layout',
        clientFormatHint: 'SM Supermarket format',
        defaultBranch: 'gensan',
      });
      assert.equal(hintRes.engineUsed, 'gemini_multimodal_hybrid');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, '/api/parse-document');
      assert.equal(calls[0].body.clientFormatHint, 'SM Supermarket format');

      // 3. Binary image -> /api/parse-document
      const imgRes = await parseDocumentUnified({
        mode: 'auto',
        strategy: 'auto_hybrid',
        fileName: 'scan.png',
        mimeType: 'image/png',
        fileBase64: 'data:image/png;base64,iVBORw0KGgo=',
        defaultBranch: 'davao_main',
      });
      assert.equal(imgRes.engineUsed, 'gemini_multimodal_hybrid');
      assert.equal(imgRes.detectedFormat, 'multimodal_scanned_po');
      assert.equal(calls.length, 2);
    }
  );
});

test('parseDocumentUnified normalizes AI PO responses, clamps confidence, and runs deterministic audit checks', async () => {
  await withMockedFetch(
    (async () =>
      new Response(
        JSON.stringify({
          success: true,
          modelUsed: 'gemini-4-hydrogen',
          result: {
            documentType: 'purchase_order',
            confidenceScore: 150,
            purchaseOrder: {
              poNumber: 'PO-HYB-22',
              clientCompany: 'General Santos Depot',
              deliveryAddress: 'Lagao, General Santos City',
              vatMode: 'exclusive',
              lineItems: [
                { itemCode: 'SKU-9', description: 'Rice 25kg', quantity: 10, uom: 'sack', unitPrice: 1200 },
              ],
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
    async () => {
      const res = await parseDocumentUnified({
        mode: 'purchase_order',
        strategy: 'ai_multimodal',
        fileName: 'po.txt',
        mimeType: 'text/plain',
        rawText: 'PO text',
        defaultBranch: 'davao_main',
      });

      assert.equal(res.engineUsed, 'gemini_multimodal_hybrid');
      assert.equal(res.modelUsed, 'gemini-4-hydrogen');
      assert.equal(res.detectedFormat, 'retail_tabular_po');
      assert.equal(res.confidenceScore, 100);
      assert.equal(res.purchaseOrder?.branchId, 'gensan');
      assert.equal(res.purchaseOrder?.lineItems[0].uom, 'sacks');
      assert.equal(res.purchaseOrder?.computedSubtotal, 12000);
      assert.equal(res.purchaseOrder?.computedTaxAmount, 1440);
      assert.equal(res.purchaseOrder?.computedTotalAmount, 13440);
      assert.equal(res.auditChecks.find((c) => c.id === 'po_number')?.severity, 'pass');
    }
  );
});

test('parseDocumentUnified normalizes AI bank_check responses and resolves detectedFormat variants', async () => {
  const scenarios = [
    {
      name: 'scanned binary check',
      mimeType: 'image/jpeg',
      fileBase64: 'data:image/jpeg;base64,/9j/4AAQ',
      bankCheck: {
        bankName: 'Metrobank',
        checkNumber: '0004928104',
        checkDate: '2026-11-20',
        payee: 'Prime Choice Marketing Corporation',
        amount: 5000,
        amountInWords: 'Five Thousand Pesos Only',
      },
      expectedFormat: 'multimodal_scanned_check',
    },
    {
      name: "manager's check",
      mimeType: 'text/plain',
      fileBase64: undefined,
      bankCheck: {
        bankName: 'BPI',
        checkType: 'managers_check',
        checkNumber: '0001122334',
        checkDate: '2026-11-20',
        payee: 'Prime Choice Marketing Corporation',
        amount: 10000,
        amountInWords: 'Ten Thousand Pesos Only',
      },
      expectedFormat: 'managers_cashiers_check',
    },
    {
      name: 'post-dated check',
      mimeType: 'text/plain',
      fileBase64: undefined,
      bankCheck: {
        bankName: 'BDO',
        checkNumber: '0009988776',
        checkDate: '2099-12-31',
        payee: 'Prime Choice Marketing Corporation',
        amount: 25000,
        amountInWords: 'Twenty-Five Thousand Pesos Only',
      },
      expectedFormat: 'post_dated_check',
    },
    {
      name: 'standard commercial check',
      mimeType: 'text/plain',
      fileBase64: undefined,
      bankCheck: {
        bankName: 'Security Bank',
        checkNumber: '0005544332',
        checkDate: new Date().toISOString().slice(0, 10),
        payee: 'Prime Choice Marketing Corporation',
        amount: 15000,
        amountInWords: 'Fifteen Thousand Pesos Only',
      },
      expectedFormat: 'philippine_commercial_check',
    },
  ];

  for (const s of scenarios) {
    await withMockedFetch(
      (async () =>
        new Response(
          JSON.stringify({
            success: true,
            modelUsed: 'gemini-3.1-flash-lite',
            result: {
              documentType: 'bank_check',
              confidenceScore: 91,
              bankCheck: s.bankCheck,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
      async () => {
        const res = await parseDocumentUnified({
          mode: 'bank_check',
          strategy: 'ai_multimodal',
          fileName: 'check',
          mimeType: s.mimeType,
          fileBase64: s.fileBase64,
          rawText: s.fileBase64 ? undefined : 'check text',
          defaultBranch: 'davao_main',
        });

        assert.equal(res.documentType, 'bank_check', s.name);
        assert.equal(res.detectedFormat, s.expectedFormat, s.name);
        assert.ok(res.auditChecks.length >= 5, s.name);
      }
    );
  }
});

test('parseDocumentUnified throws descriptive errors on HTTP error, success:false, or invalid JSON', async () => {
  await withMockedFetch(
    (async () =>
      new Response(JSON.stringify({ error: 'GEMINI_API_KEY missing' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    async () => {
      await assert.rejects(
        () =>
          parseDocumentUnified({
            mode: 'auto',
            strategy: 'ai_multimodal',
            fileName: 'po.txt',
            mimeType: 'text/plain',
            rawText: 'PO',
            defaultBranch: 'davao_main',
          }),
        /GEMINI_API_KEY missing/
      );
    }
  );

  await withMockedFetch(
    (async () =>
      new Response(JSON.stringify({ success: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    async () => {
      await assert.rejects(
        () =>
          parseDocumentUnified({
            mode: 'auto',
            strategy: 'ai_multimodal',
            fileName: 'po.txt',
            mimeType: 'text/plain',
            rawText: 'PO',
            defaultBranch: 'davao_main',
          }),
        /Document parsing request failed \(HTTP 200\)/
      );
    }
  );

  await withMockedFetch(
    (async () => new Response('not-json', { status: 502 })) as typeof fetch,
    async () => {
      await assert.rejects(
        () =>
          parseDocumentUnified({
            mode: 'auto',
            strategy: 'ai_multimodal',
            fileName: 'po.txt',
            mimeType: 'text/plain',
            rawText: 'PO',
            defaultBranch: 'davao_main',
          }),
        /HTTP 502/
      );
    }
  );
});

test('parseDocumentUnified forwards preferredChain and surfaces providerId, aiUsage, and latencyMs', async () => {
  let sentBody: Record<string, unknown> = {};
  await withMockedFetch(
    (async (_url, init) => {
      sentBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          success: true,
          providerId: 'anthropic',
          modelUsed: 'claude-haiku-4-5-20251001',
          latencyMs: 412,
          usage: {
            promptTokens: 1200,
            completionTokens: 300,
            totalTokens: 1500,
            costUsd: 0.0027,
            costPhp: 0.1566,
            pricingKnown: true,
          },
          result: {
            documentType: 'purchase_order',
            confidenceScore: 97,
            purchaseOrder: {
              poNumber: 'PO-HAIKU-1',
              clientCompany: 'Davao Buyer',
              lineItems: [{ itemCode: 'SKU-1', description: 'Oil', quantity: 1, uom: 'cases', unitPrice: 1000 }],
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,
    async () => {
      const res = await parseDocumentUnified({
        mode: 'purchase_order',
        strategy: 'ai_multimodal',
        fileName: 'po.pdf',
        mimeType: 'application/pdf',
        fileBase64: 'data:application/pdf;base64,JVBERi0=',
        defaultBranch: 'davao_main',
        preferredChain: 'anthropic:claude-haiku-4-5-20251001',
      });

      assert.equal(sentBody.preferredChain, 'anthropic:claude-haiku-4-5-20251001');
      assert.equal(res.providerId, 'anthropic');
      assert.equal(res.modelUsed, 'claude-haiku-4-5-20251001');
      assert.equal(res.latencyMs, 412);
      assert.equal(res.aiUsage?.totalTokens, 1500);
      assert.equal(res.aiUsage?.costPhp, 0.1566);
    }
  );
});
