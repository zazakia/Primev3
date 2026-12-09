/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IncomingSalesOrderEmail } from '../types/salesOrder';

export const DEFAULT_MONITORED_MAILBOX_LABEL = 'Connected Google Mailbox';
export const VALID_MONITOR_INTERVALS = [0, 2, 5, 15] as const;
export type MonitorIntervalMinutes = (typeof VALID_MONITOR_INTERVALS)[number];

export interface SalesOrderAlertPreferences {
  enabled: boolean;
  emailAlertsEnabled: boolean;
  browserPushEnabled: boolean;
  monitorIntervalMinutes: MonitorIntervalMinutes;
  recipientEmail: string;
}

export const DEFAULT_ORDER_ALERT_PREFERENCES: SalesOrderAlertPreferences = {
  enabled: false,
  emailAlertsEnabled: true,
  browserPushEnabled: false,
  monitorIntervalMinutes: 5,
  recipientEmail: '',
};

export function resolveMonitoredMailboxLabel(mailbox?: string | null): string {
  const trimmed = String(mailbox || '').trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_MONITORED_MAILBOX_LABEL;
}

export interface SalesOrderAlertEmailPayload {
  to: string;
  subject: string;
  textBody: string;
  orderCount: number;
  estimatedTotal: number;
  emailIds: string[];
}

export function isValidMonitorInterval(value: unknown): value is MonitorIntervalMinutes {
  return (
    typeof value === 'number' &&
    (VALID_MONITOR_INTERVALS as readonly number[]).includes(value)
  );
}

export function isValidAlertEmail(email: string): boolean {
  const trimmed = String(email || '').trim();
  if (trimmed.length < 3 || trimmed.length > 254) return false;
  if (/[\r\n\s]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function normalizeOrderAlertPreferences(
  raw?: Partial<{
    salesOrderAlertsEnabled: unknown;
    salesOrderEmailAlertsEnabled: unknown;
    salesOrderBrowserPushEnabled: unknown;
    salesOrderMonitorIntervalMinutes: unknown;
    alertRecipientEmail: unknown;
  }> | null,
  fallbackEmail = ''
): SalesOrderAlertPreferences {
  const fallback = isValidAlertEmail(fallbackEmail) ? fallbackEmail.trim() : '';

  const rawRecipient =
    typeof raw?.alertRecipientEmail === 'string' ? raw.alertRecipientEmail.trim().slice(0, 254) : '';

  const interval = isValidMonitorInterval(raw?.salesOrderMonitorIntervalMinutes)
    ? raw.salesOrderMonitorIntervalMinutes
    : DEFAULT_ORDER_ALERT_PREFERENCES.monitorIntervalMinutes;

  return {
    enabled:
      typeof raw?.salesOrderAlertsEnabled === 'boolean'
        ? raw.salesOrderAlertsEnabled
        : DEFAULT_ORDER_ALERT_PREFERENCES.enabled,
    emailAlertsEnabled:
      typeof raw?.salesOrderEmailAlertsEnabled === 'boolean'
        ? raw.salesOrderEmailAlertsEnabled
        : DEFAULT_ORDER_ALERT_PREFERENCES.emailAlertsEnabled,
    browserPushEnabled:
      typeof raw?.salesOrderBrowserPushEnabled === 'boolean'
        ? raw.salesOrderBrowserPushEnabled
        : DEFAULT_ORDER_ALERT_PREFERENCES.browserPushEnabled,
    monitorIntervalMinutes: interval,
    recipientEmail: isValidAlertEmail(rawRecipient) ? rawRecipient : fallback,
  };
}

/**
 * Pure diffing helper that identifies newly captured incoming sales order emails
 * not already present in the baseline seen set or already encoded into the ledger.
 */
export function detectNewIncomingSalesOrders(
  previouslySeenIds: ReadonlySet<string>,
  fetchedEmails: IncomingSalesOrderEmail[],
  encodedEmailIds: ReadonlySet<string> = new Set()
): IncomingSalesOrderEmail[] {
  return fetchedEmails.filter(
    (email) =>
      Boolean(email.id) &&
      !previouslySeenIds.has(email.id) &&
      !encodedEmailIds.has(email.id)
  );
}

function sanitizeHeaderValue(value: string): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function formatPhpPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `PHP ${safe.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Builds a clean, structured alert email summary for newly captured incoming sales orders.
 */
export function buildSalesOrderAlertEmailPayload(
  recipientEmail: string,
  orders: IncomingSalesOrderEmail[],
  options?: {
    monitoredMailbox?: string;
    branchLabel?: string;
    isTest?: boolean;
  }
): SalesOrderAlertEmailPayload {
  const monitoredMailbox = resolveMonitoredMailboxLabel(options?.monitoredMailbox);
  const branchLabel = options?.branchLabel || 'Davao Main Depot (WH-DVO-01)';
  const safeRecipient = sanitizeHeaderValue(recipientEmail);

  if (options?.isTest || orders.length === 0) {
    const subject = sanitizeHeaderValue(
      `[Prime Choice ERP] Test Push-Email Alert (${monitoredMailbox} Monitor)`
    );
    const textBody = [
      'Prime Choice Marketing Corporation — Sales Order Monitor Alert',
      '==============================================================',
      '',
      'This is a verification alert confirming that push-email alerts are active for your account.',
      '',
      `Monitored Inbox : ${monitoredMailbox}`,
      `Active Branch   : ${branchLabel}`,
      `Alert Recipient : ${safeRecipient}`,
      `Timestamp       : ${new Date().toISOString()}`,
      '',
      'When new client Purchase Orders arrive in the monitored mailbox, Prime Choice ERP will notify you and prepare an email alert summary for dispatch.',
    ].join('\n');

    return {
      to: safeRecipient,
      subject,
      textBody,
      orderCount: 0,
      estimatedTotal: 0,
      emailIds: [],
    };
  }

  const estimatedTotal = orders.reduce(
    (sum, email) => sum + (Number(email.suggestedOrder?.totalAmount) || 0),
    0
  );

  const subject =
    orders.length === 1
      ? sanitizeHeaderValue(
          `[Prime Choice ERP] New Sales Order Captured: ${
            orders[0].suggestedOrder?.clientPoNumber || orders[0].subject
          }`
        )
      : sanitizeHeaderValue(
          `[Prime Choice ERP] ${orders.length} New Incoming Sales Orders Captured (${formatPhpPlain(
            estimatedTotal
          )})`
        );

  const lines: string[] = [
    'Prime Choice Marketing Corporation — Incoming Sales Order Alert',
    '===============================================================',
    '',
    `Monitored Inbox : ${monitoredMailbox}`,
    `Active Branch   : ${branchLabel}`,
    `Captured Orders : ${orders.length}`,
    `Est. Gross Total: ${formatPhpPlain(estimatedTotal)} (VAT-inclusive)`,
    '',
    'Captured Purchase Order Summary:',
    '--------------------------------',
  ];

  orders.forEach((email, idx) => {
    const suggested = email.suggestedOrder || {};
    const itemCount = suggested.lineItems?.length || 0;
    const total = Number(suggested.totalAmount) || 0;
    lines.push(
      `${idx + 1}. ${suggested.clientCompany || email.fromName} <${email.fromEmail}>`,
      `   Subject   : ${sanitizeHeaderValue(email.subject)}`,
      `   PO Ref    : ${suggested.clientPoNumber || 'Not detected'}`,
      `   Extracted : ${itemCount} line item(s) | Est. Total: ${formatPhpPlain(total)}`,
      `   Received  : ${email.receivedAt || email.date}`,
      ''
    );
  });

  lines.push(
    'Open Prime Choice ERP -> Sales Orders -> Inbound Sales Order Emails to review side-by-side or encode into Cloud Firestore.'
  );

  return {
    to: safeRecipient,
    subject,
    textBody: lines.join('\n'),
    orderCount: orders.length,
    estimatedTotal,
    emailIds: orders.map((o) => o.id),
  };
}

/**
 * Encodes an RFC 2822 UTF-8 email message into Base64URL format required by Gmail API users.messages.send.
 * Strips CR/LF characters from headers to prevent header injection.
 */
export function encodeRfc2822MessageBase64Url(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const safeTo = sanitizeHeaderValue(params.to);
  const safeSubject = sanitizeHeaderValue(params.subject);
  const encodedSubject = `=?UTF-8?B?${bytesToBase64(new TextEncoder().encode(safeSubject))}?=`;

  const rawMessage = [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.body.replace(/\r?\n/g, '\r\n'),
  ].join('\r\n');

  const bytes = new TextEncoder().encode(rawMessage);
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Triggers a native Browser / PWA Notification if permission is granted.
 */
export function triggerBrowserOrderNotification(
  orders: IncomingSalesOrderEmail[],
  monitoredMailbox?: string
): boolean {
  const mailboxLabel = resolveMonitoredMailboxLabel(monitoredMailbox);
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted' || orders.length === 0) {
    return false;
  }

  const total = orders.reduce(
    (sum, email) => sum + (Number(email.suggestedOrder?.totalAmount) || 0),
    0
  );
  const title =
    orders.length === 1
      ? `New Sales Order from ${orders[0].suggestedOrder?.clientCompany || orders[0].fromName}`
      : `${orders.length} New Sales Orders Captured`;
  const body =
    orders.length === 1
      ? `${orders[0].subject} • Est. ${formatPhpPlain(total)} (${mailboxLabel})`
      : `Monitored ${mailboxLabel} captured ${orders.length} new POs totaling ${formatPhpPlain(total)}.`;

  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `pcmc-sales-orders-${orders[0].id}`,
    });
    return true;
  } catch {
    return false;
  }
}
