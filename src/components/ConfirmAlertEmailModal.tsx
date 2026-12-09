/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Loader2,
  LogIn,
  Mail,
  Send,
  X,
} from 'lucide-react';
import { IncomingSalesOrderEmail } from '../types/salesOrder';
import {
  resolveMonitoredMailboxLabel,
  SalesOrderAlertEmailPayload,
} from '../utils/orderAlertService';
import { sendSalesOrderAlertEmail } from '../services/gmailSalesOrders';
import { connectGmailMailboxAccount, getCachedAccessToken } from '../services/googleAuth';

interface ConfirmAlertEmailModalProps {
  isOpen: boolean;
  payload: SalesOrderAlertEmailPayload | null;
  orders?: IncomingSalesOrderEmail[];
  monitoredMailbox?: string;
  isTestAlert?: boolean;
  onClose: () => void;
  onSent?: (messageId?: string) => void;
}

export const ConfirmAlertEmailModal: React.FC<ConfirmAlertEmailModalProps> = ({
  isOpen,
  payload,
  orders = [],
  monitoredMailbox,
  isTestAlert = false,
  onClose,
  onSent,
}) => {
  const mailboxLabel = resolveMonitoredMailboxLabel(monitoredMailbox);
  const [isSending, setIsSending] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  if (!isOpen || !payload) return null;

  const handleConfirmSend = async () => {
    setIsSending(true);
    setError(null);
    setNeedsReconnect(false);

    try {
      const token = getCachedAccessToken();
      const result = await sendSalesOrderAlertEmail(token, payload);
      if (result.success) {
        onSent?.(result.messageId);
        onClose();
      } else {
        setError(result.error || 'Unable to send push-email alert via Gmail.');
        setNeedsReconnect(Boolean(result.needsReconnect));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unexpected Gmail send error.');
    } finally {
      setIsSending(false);
    }
  };

  const handleReconnectGmail = async () => {
    setIsReconnecting(true);
    setError(null);
    try {
      const res = await connectGmailMailboxAccount({ forceConsent: true });
      if (res?.accessToken) {
        setNeedsReconnect(false);
      } else {
        setError('Google sign-in window was closed before authorizing Gmail send permission.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reconnect Gmail.');
    } finally {
      setIsReconnecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-alert-email-title"
    >
      <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 id="confirm-alert-email-title" className="font-bold text-base">
                {isTestAlert ? 'Confirm Test Push-Email Alert' : 'Confirm Push-Email Sales Order Alert'}
              </h2>
              <p className="text-xs text-slate-300">
                Review details before sending via Gmail on behalf of your account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close email alert confirmation"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 flex items-start gap-2.5">
            <Mail className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              {isTestAlert ? (
                <span>
                  This will send a <strong>test push-email alert</strong> via Gmail to{' '}
                  <strong className="font-mono">{payload.to}</strong> for the{' '}
                  <strong className="font-mono">{mailboxLabel}</strong> monitor.
                </span>
              ) : (
                <span>
                  This will send an email alert via Gmail to{' '}
                  <strong className="font-mono">{payload.to}</strong> covering{' '}
                  <strong>
                    {payload.orderCount} incoming sales {payload.orderCount === 1 ? 'order' : 'orders'}
                  </strong>{' '}
                  captured from <strong className="font-mono">{mailboxLabel}</strong>.
                </span>
              )}
            </div>
          </div>

          {/* Recipient & Subject */}
          <div className="grid grid-cols-1 gap-2.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="font-semibold text-slate-500">Recipient (To)</span>
              <span className="font-mono font-bold text-slate-900 break-all">{payload.to}</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-t border-slate-200 pt-2">
              <span className="font-semibold text-slate-500">Subject</span>
              <span className="font-semibold text-slate-900 sm:text-right">{payload.subject}</span>
            </div>
            {!isTestAlert && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-t border-slate-200 pt-2">
                <span className="font-semibold text-slate-500">Captured Volume</span>
                <span className="font-mono font-bold text-emerald-700">
                  {payload.orderCount} {payload.orderCount === 1 ? 'order' : 'orders'} • ₱
                  {payload.estimatedTotal.toLocaleString('en-PH', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            )}
          </div>

          {/* Captured Orders List */}
          {orders.length > 0 && (
            <div className="space-y-2">
              <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                Included Incoming Purchase Orders ({orders.length})
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-40 overflow-y-auto">
                {orders.map((order) => (
                  <div key={order.id} className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {order.suggestedOrder?.clientCompany || order.fromName}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{order.subject}</div>
                    </div>
                    <div className="font-mono font-bold text-slate-800 shrink-0">
                      ₱
                      {(order.suggestedOrder?.totalAmount || 0).toLocaleString('en-PH', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Email Message Preview */}
          <div className="space-y-1.5">
            <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
              Email Body Preview
            </div>
            <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-xl text-[11px] font-mono whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
              {payload.textBody}
            </pre>
          </div>

          {error && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {needsReconnect && (
                <button
                  type="button"
                  disabled={isReconnecting}
                  onClick={() => {
                    void handleReconnectGmail();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  {isReconnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span>Reconnect Gmail with Send Permission</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSending}
            onClick={() => {
              void handleConfirmSend();
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sending Alert...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Confirm &amp; Send Email Alert</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
