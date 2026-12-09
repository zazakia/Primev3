import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSalesOrderFromEmail,
  clearGmailAttachmentAnalysisCache,
  fetchGmailProfile,
  fetchGmailSalesOrders,
  reanalyzeEmailAttachment,
} from './gmailSalesOrders';
import { buildGmailProviderCustomParameters, GMAIL_SCOPES } from './googleAuth';

function toBase64Url(text: string): string {
  return Buffer.from(text, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

test('buildGmailProviderCustomParameters allows selecting any Google account with no hardcoded login_hint', () => {
  const defaultParams = buildGmailProviderCustomParameters();
  assert.equal(defaultParams.prompt, 'select_account');
  assert.equal('login_hint' in defaultParams, false);

  const consentParams = buildGmailProviderCustomParameters({ forceConsent: true });
  assert.equal(consentParams.prompt, 'select_account consent');
  assert.equal('login_hint' in consentParams, false);

  const customHintParams = buildGmailProviderCustomParameters({
    loginHint: 'orders@primechoice.ph',
  });
  assert.equal(customHintParams.login_hint, 'orders@primechoice.ph');
  assert.equal(customHintParams.prompt, 'select_account');

  assert.ok(GMAIL_SCOPES.includes('https://www.googleapis.com/auth/gmail.readonly'));
  assert.ok(GMAIL_SCOPES.includes('https://www.googleapis.com/auth/gmail.send'));
});

test('fetchGmailSalesOrders works for any authenticated Google account and tags targetMailbox dynamically', async () => {
  const originalFetch = globalThis.fetch;

  const sampleBody = [
    'FROM: Gaisano Mall of Davao Corp',
    'PO #PO-GMALL-2026-991',
    'DELIVERY ADDRESS: J.P. Laurel Ave, Bajada, Davao City',
    '1. PCMC-BOX-101 Corrugated Display Box Qty: 20 boxes @ PHP 1,500.00',
  ].join('\n');

  const testAccounts = ['orders@primechoice.ph', 'sales.team@gmail.com'];

  try {
    for (const accountEmail of testAccounts) {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith('/users/me/profile')) {
          return new Response(JSON.stringify({ emailAddress: accountEmail }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/users/me/messages?q=')) {
          return new Response(JSON.stringify({ messages: [{ id: 'msg_po_1', threadId: 'th_1' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/users/me/messages/msg_po_1')) {
          return new Response(
            JSON.stringify({
              id: 'msg_po_1',
              threadId: 'th_1',
              internalDate: String(Date.parse('2026-12-01T08:00:00Z')),
              snippet: 'PO #PO-GMALL-2026-991 for 20 boxes',
              payload: {
                mimeType: 'text/plain',
                headers: [
                  { name: 'Subject', value: 'Purchase Order PO-GMALL-2026-991' },
                  { name: 'From', value: 'Maria Santos <maria@gaisano.ph>' },
                  { name: 'Date', value: 'Tue, 01 Dec 2026 16:00:00 +0800' },
                ],
                body: {
                  data: toBase64Url(sampleBody),
                },
              },
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      const profile = await fetchGmailProfile('mock_token_123');
      assert.equal(profile.emailAddress, accountEmail);

      const res = await fetchGmailSalesOrders('mock_token_123');
      assert.equal(res.isLive, true);
      assert.equal(res.connectedEmail, accountEmail);
      assert.equal(res.emails.length, 1);
      assert.equal(res.emails[0].targetMailbox, accountEmail);
      assert.equal(res.emails[0].suggestedOrder.clientPoNumber, 'PO-GMALL-2026-991');

      const salesOrder = buildSalesOrderFromEmail(res.emails[0], 'SO-PCMC-2026-9001');
      assert.ok(salesOrder.notes?.includes(accountEmail));
      // Ensure no unwhitelisted Firestore fields were added to SalesOrder
      assert.equal('targetMailbox' in salesOrder, false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchGmailSalesOrders inspects attached PDF/image/Excel files, extracts PO attachments, and filters out non-PO attachments', async () => {
  const originalFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/users/me/profile')) {
        return new Response(JSON.stringify({ emailAddress: 'intake@primechoice.ph' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/users/me/messages?q=')) {
        // Confirm broadened query includes has:attachment
        assert.ok(decodeURIComponent(url).includes('has:attachment'));
        return new Response(
          JSON.stringify({
            messages: [
              { id: 'msg_pdf_po', threadId: 'th_pdf' },
              { id: 'msg_flyer_non_po', threadId: 'th_flyer' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/users/me/messages/msg_pdf_po/attachments/att_pdf_01')) {
        return new Response(
          JSON.stringify({
            size: 14500,
            data: toBase64Url('%PDF-1.4 fake-po-bytes'),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/users/me/messages/msg_pdf_po?format=full')) {
        return new Response(
          JSON.stringify({
            id: 'msg_pdf_po',
            threadId: 'th_pdf',
            internalDate: String(Date.parse('2026-12-03T09:00:00Z')),
            snippet: 'Please see attached document for processing.',
            payload: {
              mimeType: 'multipart/mixed',
              headers: [
                { name: 'Subject', value: 'Please see attached file' },
                { name: 'From', value: 'Elena Cruz <elena@smretail.ph>' },
                { name: 'Date', value: 'Thu, 03 Dec 2026 17:00:00 +0800' },
              ],
              parts: [
                {
                  mimeType: 'text/plain',
                  body: { data: toBase64Url('Hi team, please process the attached file.') },
                },
                {
                  filename: 'SM_Davao_PO_88492.pdf',
                  mimeType: 'application/pdf',
                  headers: [{ name: 'Content-Disposition', value: 'attachment; filename="SM_Davao_PO_88492.pdf"' }],
                  body: { attachmentId: 'att_pdf_01', size: 14500 },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/users/me/messages/msg_flyer_non_po/attachments/att_img_99')) {
        return new Response(
          JSON.stringify({
            size: 32000,
            data: toBase64Url('fake-png-brochure-bytes'),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/users/me/messages/msg_flyer_non_po?format=full')) {
        return new Response(
          JSON.stringify({
            id: 'msg_flyer_non_po',
            threadId: 'th_flyer',
            internalDate: String(Date.parse('2026-12-03T08:00:00Z')),
            snippet: 'Check out our holiday promo!',
            payload: {
              mimeType: 'multipart/mixed',
              headers: [
                { name: 'Subject', value: 'Holiday Brochure' },
                { name: 'From', value: 'Marketing <promo@example.com>' },
                { name: 'Date', value: 'Thu, 03 Dec 2026 16:00:00 +0800' },
              ],
              parts: [
                {
                  mimeType: 'text/plain',
                  body: { data: toBase64Url('Attached is our holiday flyer. Unsubscribe anytime.') },
                },
                {
                  filename: 'holiday_flyer.png',
                  mimeType: 'image/png',
                  body: { attachmentId: 'att_img_99', size: 32000 },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === '/api/parse-email-po') {
        const body = JSON.parse(String(init?.body || '{}'));
        if (body.attachment?.fileName === 'SM_Davao_PO_88492.pdf') {
          return new Response(
            JSON.stringify({
              success: true,
              result: {
                isPurchaseOrder: true,
                documentClassification: 'purchase_order',
                classificationReason: 'PDF contains SM Retail Purchase Order #PO-SM-88492 with 2 line items.',
                detectedFormatLabel: 'PDF Purchase Order',
                confidenceScore: 96,
                summary: 'SM Retail PO-SM-88492 for 2 items.',
                purchaseOrder: {
                  poNumber: 'PO-SM-88492',
                  clientCompany: 'SM Retail Davao Corp',
                  clientName: 'Elena Cruz',
                  deliveryAddress: 'Quimpo Blvd, Ecoland, Davao City',
                  paymentTerms: '30 Days Net',
                  vatMode: 'exclusive',
                  lineItems: [
                    {
                      itemCode: 'PCMC-OIL-1L',
                      description: 'Premium Palm Oil 1L',
                      quantity: 10,
                      uom: 'cases',
                      unitPrice: 1200,
                      lineTotal: 12000,
                    },
                    {
                      itemCode: 'PCMC-SRD-155',
                      description: 'Canned Sardines 155g',
                      quantity: 20,
                      uom: 'cases',
                      unitPrice: 900,
                      lineTotal: 18000,
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              isPurchaseOrder: false,
              documentClassification: 'other',
              classificationReason: 'Promotional marketing flyer, not a Purchase Order.',
              detectedFormatLabel: 'PNG Image',
              confidenceScore: 98,
              summary: 'Non-PO marketing image.',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const res = await fetchGmailSalesOrders('mock_token_att');
    assert.equal(res.isLive, true);
    assert.equal(res.attachmentPoCount, 1);
    assert.equal(res.skippedNonPoCount, 1);
    assert.equal(res.emails.length, 1);

    const poEmail = res.emails[0];
    assert.equal(poEmail.id, 'msg_pdf_po');
    assert.equal(poEmail.extractionSource, 'attachment');
    assert.equal(poEmail.primaryPoAttachment?.fileName, 'SM_Davao_PO_88492.pdf');
    assert.ok(poEmail.primaryPoAttachment?.dataUrl?.startsWith('data:application/pdf;base64,'));
    assert.equal(poEmail.suggestedOrder.clientPoNumber, 'PO-SM-88492');
    assert.equal(poEmail.suggestedOrder.clientCompany, 'SM Retail Davao Corp');
    assert.equal(poEmail.suggestedOrder.lineItems?.length, 2);
    assert.equal(poEmail.suggestedOrder.subtotal, 30000);
    assert.equal(poEmail.suggestedOrder.taxAmount, 3600);
    assert.equal(poEmail.suggestedOrder.totalAmount, 33600);

    // Auto-encode must stay 100% Firestore-whitelisted (no attachments/dataUrl on SalesOrder)
    const committed = buildSalesOrderFromEmail(poEmail, 'SO-PCMC-2026-9100');
    assert.equal(committed.clientPoNumber, 'PO-SM-88492');
    assert.equal(committed.totalAmount, 33600);
    assert.ok(committed.notes?.includes('SM_Davao_PO_88492.pdf'));
    assert.equal('attachments' in committed, false);
    assert.equal('primaryPoAttachment' in committed, false);

    // Verify reanalyzeEmailAttachment works on demand
    const retryRes = await reanalyzeEmailAttachment(
      'mock_token_att',
      poEmail,
      poEmail.primaryPoAttachment!
    );
    assert.equal(retryRes.error, undefined);
    assert.equal(retryRes.updatedEmail.suggestedOrder.clientPoNumber, 'PO-SM-88492');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchGmailSalesOrders caches analyzed attachments and short-circuits on HTTP 429 quota limit', async () => {
  const originalFetch = globalThis.fetch;
  clearGmailAttachmentAnalysisCache();
  let parseApiCalls = 0;

  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/users/me/profile')) {
        return new Response(JSON.stringify({ emailAddress: 'ops@primechoice.ph' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/users/me/messages?q=')) {
        return new Response(
          JSON.stringify({
            messages: [
              { id: 'msg_q1', threadId: 'th_q1' },
              { id: 'msg_q2', threadId: 'th_q2' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/attachments/')) {
        return new Response(
          JSON.stringify({ size: 2048, data: toBase64Url('%PDF-1.7 sample pdf') }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/users/me/messages/msg_q')) {
        const msgId = url.includes('msg_q1') ? 'msg_q1' : 'msg_q2';
        return new Response(
          JSON.stringify({
            id: msgId,
            threadId: `th_${msgId}`,
            internalDate: String(Date.parse('2026-12-04T09:00:00Z')),
            snippet: 'Purchase Order PO-Q-100',
            payload: {
              mimeType: 'multipart/mixed',
              headers: [
                { name: 'Subject', value: `Purchase Order ${msgId}` },
                { name: 'From', value: 'Buyer <buyer@corp.ph>' },
                { name: 'Date', value: 'Fri, 04 Dec 2026 09:00:00 +0800' },
              ],
              parts: [
                {
                  filename: `${msgId}.pdf`,
                  mimeType: 'application/pdf',
                  body: { attachmentId: `att_${msgId}`, size: 2048 },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/parse-email-po') {
        parseApiCalls++;
        return new Response(
          JSON.stringify({
            error: 'Gemini API free-tier quota was reached.',
            quotaExceeded: true,
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const res = await fetchGmailSalesOrders('mock_token_quota');
    assert.equal(res.isLive, true);
    // Must stop after the FIRST 429 instead of hammering msg_q2
    assert.equal(parseApiCalls, 1);
    assert.ok(res.quotaWarning && res.quotaWarning.includes('quota'));
  } finally {
    clearGmailAttachmentAnalysisCache();
    globalThis.fetch = originalFetch;
  }
});

test('fetchGmailSalesOrders without a token returns multi-account prompt with no hardcoded account', async () => {
  const res = await fetchGmailSalesOrders(null);
  assert.equal(res.isLive, false);
  assert.equal(res.emails.length, 0);
  assert.ok(res.error && res.error.includes('any Google account'));
  assert.equal(res.error?.includes('pinoygym@gmail.com'), false);
});
