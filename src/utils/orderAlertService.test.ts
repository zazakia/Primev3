import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSalesOrderAlertEmailPayload,
  DEFAULT_MONITORED_MAILBOX_LABEL,
  DEFAULT_ORDER_ALERT_PREFERENCES,
  detectNewIncomingSalesOrders,
  encodeRfc2822MessageBase64Url,
  isValidAlertEmail,
  normalizeOrderAlertPreferences,
  resolveMonitoredMailboxLabel,
} from './orderAlertService';
import { IncomingSalesOrderEmail } from '../types/salesOrder';

function makeIncomingEmail(id: string, company: string, total: number, poNumber?: string): IncomingSalesOrderEmail {
  return {
    id,
    threadId: `thread_${id}`,
    subject: `Purchase Order ${poNumber || id}`,
    fromName: company,
    fromEmail: 'buyer@client.ph',
    date: 'Thu, 19 Nov 2026 09:00:00 +0800',
    receivedAt: '2026-11-19T01:00:00.000Z',
    snippet: `PO for ${company}`,
    bodyText: `FROM: ${company}\nPO #${poNumber || id}`,
    hasAttachment: false,
    isSalesOrder: true,
    confidenceScore: 95,
    status: 'new',
    suggestedOrder: {
      clientCompany: company,
      clientName: company,
      clientPoNumber: poNumber,
      lineItems: [
        {
          id: `li_${id}`,
          itemCode: 'SKU-100',
          description: 'Commercial Pack',
          quantity: 10,
          uom: 'cases',
          unitPrice: total / 10,
          lineTotal: total,
        },
      ],
      totalAmount: total,
    },
  };
}

test('normalizeOrderAlertPreferences applies safe defaults and clamps invalid values', () => {
  const defaults = normalizeOrderAlertPreferences(undefined, 'staff@primechoice.ph');
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.emailAlertsEnabled, true);
  assert.equal(defaults.browserPushEnabled, false);
  assert.equal(defaults.monitorIntervalMinutes, 5);
  assert.equal(defaults.recipientEmail, 'staff@primechoice.ph');

  const normalized = normalizeOrderAlertPreferences(
    {
      salesOrderAlertsEnabled: true,
      salesOrderEmailAlertsEnabled: true,
      salesOrderBrowserPushEnabled: true,
      salesOrderMonitorIntervalMinutes: 99, // invalid interval -> falls back to default 5
      alertRecipientEmail: 'not-an-email', // invalid email -> falls back to fallbackEmail
    },
    'ops@primechoice.ph'
  );
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.browserPushEnabled, true);
  assert.equal(normalized.monitorIntervalMinutes, DEFAULT_ORDER_ALERT_PREFERENCES.monitorIntervalMinutes);
  assert.equal(normalized.recipientEmail, 'ops@primechoice.ph');

  const validCustom = normalizeOrderAlertPreferences(
    {
      salesOrderAlertsEnabled: true,
      salesOrderEmailAlertsEnabled: false,
      salesOrderBrowserPushEnabled: true,
      salesOrderMonitorIntervalMinutes: 2,
      alertRecipientEmail: 'alerts@primechoice.ph',
    },
    'ops@primechoice.ph'
  );
  assert.equal(validCustom.emailAlertsEnabled, false);
  assert.equal(validCustom.monitorIntervalMinutes, 2);
  assert.equal(validCustom.recipientEmail, 'alerts@primechoice.ph');
});

test('isValidAlertEmail rejects malformed and CRLF-injected addresses', () => {
  assert.equal(isValidAlertEmail('pinoygym@gmail.com'), true);
  assert.equal(isValidAlertEmail('sales.alerts+dvo@primechoice.com.ph'), true);
  assert.equal(isValidAlertEmail(''), false);
  assert.equal(isValidAlertEmail('plain-text'), false);
  assert.equal(isValidAlertEmail('pinoygym@gmail.com\r\nBcc: attacker@evil.com'), false);
});

test('detectNewIncomingSalesOrders returns only unseen and unencoded incoming POs', () => {
  const seen = new Set(['msg_1', 'msg_2']);
  const encoded = new Set(['msg_3']);
  const fetched = [
    makeIncomingEmail('msg_1', 'Old Client', 10000),
    makeIncomingEmail('msg_2', 'Seen Client', 20000),
    makeIncomingEmail('msg_3', 'Already Encoded Corp', 30000),
    makeIncomingEmail('msg_4', 'Davao Fresh Mart', 45000, 'PO-2026-044'),
    makeIncomingEmail('msg_5', 'GenSan Retail Hub', 65000, 'PO-2026-045'),
  ];

  const newlyCaptured = detectNewIncomingSalesOrders(seen, fetched, encoded);
  assert.equal(newlyCaptured.length, 2);
  assert.deepEqual(
    newlyCaptured.map((e) => e.id),
    ['msg_4', 'msg_5']
  );
});

test('buildSalesOrderAlertEmailPayload formats single, batch, and test alerts cleanly for any mailbox', () => {
  assert.equal(resolveMonitoredMailboxLabel(undefined), DEFAULT_MONITORED_MAILBOX_LABEL);
  assert.equal(resolveMonitoredMailboxLabel('  orders@primechoice.ph  '), 'orders@primechoice.ph');

  const single = buildSalesOrderAlertEmailPayload(
    'ops.alerts@primechoice.ph',
    [makeIncomingEmail('msg_4', 'Davao Fresh Mart', 45000.5, 'PO-2026-044')],
    { monitoredMailbox: 'orders@primechoice.ph', branchLabel: 'Davao Main (WH-DVO-01)' }
  );
  assert.equal(single.to, 'ops.alerts@primechoice.ph');
  assert.equal(single.orderCount, 1);
  assert.equal(single.estimatedTotal, 45000.5);
  assert.match(single.subject, /PO-2026-044/);
  assert.match(single.textBody, /Davao Fresh Mart/);
  assert.match(single.textBody, /orders@primechoice\.ph/);
  assert.match(single.textBody, /PHP 45,000\.50/);

  const batch = buildSalesOrderAlertEmailPayload('ops@primechoice.ph', [
    makeIncomingEmail('msg_4', 'Davao Fresh Mart', 45000),
    makeIncomingEmail('msg_5', 'GenSan Retail Hub', 55000),
  ]);
  assert.equal(batch.orderCount, 2);
  assert.equal(batch.estimatedTotal, 100000);
  assert.match(batch.subject, /2 New Incoming Sales Orders Captured/);
  assert.deepEqual(batch.emailIds, ['msg_4', 'msg_5']);

  const testPayload = buildSalesOrderAlertEmailPayload('anyuser@gmail.com', [], {
    monitoredMailbox: 'sales.desk@gmail.com',
    isTest: true,
  });
  assert.equal(testPayload.orderCount, 0);
  assert.match(testPayload.subject, /Test Push-Email Alert/);
  assert.match(testPayload.textBody, /sales\.desk@gmail\.com/);
});

test('encodeRfc2822MessageBase64Url produces URL-safe Base64 and strips CR/LF from headers', () => {
  const raw = encodeRfc2822MessageBase64Url({
    to: 'pinoygym@gmail.com\r\nBcc: spoof@evil.com',
    subject: 'New PO — ₱45,000.00\r\nX-Injected: yes',
    body: 'Line 1\nLine 2 — ₱45,000.00',
  });

  // Base64URL must not contain +, /, or =
  assert.doesNotMatch(raw, /[+/=]/);

  // Decode back to verify MIME headers and CRLF stripping
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4);
  const decoded = Buffer.from(padded, 'base64').toString('utf-8');
  const [headerBlock, bodyBlock] = decoded.split('\r\n\r\n');
  assert.ok(headerBlock.includes('To: pinoygym@gmail.com Bcc: spoof@evil.com'));
  assert.ok(!headerBlock.includes('\r\nBcc:'));
  assert.ok(!headerBlock.includes('\r\nX-Injected:'));
  assert.ok(headerBlock.includes('MIME-Version: 1.0'));
  assert.equal(bodyBlock, 'Line 1\r\nLine 2 — ₱45,000.00');
});
