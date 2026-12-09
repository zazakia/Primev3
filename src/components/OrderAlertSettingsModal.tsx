/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildSalesOrderAlertEmailPayload,
  isValidAlertEmail,
  MonitorIntervalMinutes,
  resolveMonitoredMailboxLabel,
  SalesOrderAlertEmailPayload,
  SalesOrderAlertPreferences,
  VALID_MONITOR_INTERVALS,
} from '../utils/orderAlertService';
import { ConfirmAlertEmailModal } from './ConfirmAlertEmailModal';

interface OrderAlertSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: SalesOrderAlertPreferences;
  branchLabel: string;
  userEmail?: string;
  monitoredMailbox?: string;
  onSavePreferences: (prefs: SalesOrderAlertPreferences) => Promise<void>;
  onToast?: (message: string) => void;
}

const INTERVAL_LABELS: Record<MonitorIntervalMinutes, string> = {
  0: 'Manual sync only',
  2: 'Every 2 minutes',
  5: 'Every 5 minutes (Recommended)',
  15: 'Every 15 minutes',
};

export const OrderAlertSettingsModal: React.FC<OrderAlertSettingsModalProps> = ({
  isOpen,
  onClose,
  preferences,
  branchLabel,
  userEmail,
  monitoredMailbox,
  onSavePreferences,
  onToast,
}) => {
  const activeMailboxLabel = resolveMonitoredMailboxLabel(monitoredMailbox || userEmail);
  const [draft, setDraft] = useState<SalesOrderAlertPreferences>(preferences);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      return 'unsupported';
    }
    return Notification.permission;
  });
  const [testAlertPayload, setTestAlertPayload] = useState<SalesOrderAlertEmailPayload | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(preferences);
      setError(null);
      if (typeof window !== 'undefined' && typeof Notification !== 'undefined') {
        setBrowserPermission(Notification.permission);
      } else {
        setBrowserPermission('unsupported');
      }
    }
  }, [isOpen, preferences]);

  if (!isOpen) return null;

  const handleRequestBrowserPermission = async () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setBrowserPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserPermission(result);
      if (result === 'granted') {
        setDraft((prev) => ({ ...prev, browserPushEnabled: true }));
        onToast?.('Browser push notifications enabled for incoming sales orders.');
      } else if (result === 'denied') {
        setDraft((prev) => ({ ...prev, browserPushEnabled: false }));
      }
    } catch {
      setError('Unable to request browser notification permission in this window.');
    }
  };

  const handleToggleBrowserPush = async () => {
    if (draft.browserPushEnabled) {
      setDraft((prev) => ({ ...prev, browserPushEnabled: false }));
      return;
    }
    if (browserPermission === 'granted') {
      setDraft((prev) => ({ ...prev, browserPushEnabled: true }));
    } else if (browserPermission === 'default') {
      await handleRequestBrowserPermission();
    } else if (browserPermission === 'denied') {
      setError('Browser notifications are blocked in your browser site settings. Re-enable them in your browser address bar.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = draft.recipientEmail.trim();
    if (draft.enabled && draft.emailAlertsEnabled && !isValidAlertEmail(trimmedEmail)) {
      setError('Please enter a valid recipient email address for push-email alerts.');
      return;
    }

    const sanitized: SalesOrderAlertPreferences = {
      ...draft,
      recipientEmail: isValidAlertEmail(trimmedEmail)
        ? trimmedEmail
        : userEmail || monitoredMailbox || '',
    };

    setIsSaving(true);
    try {
      await onSavePreferences(sanitized);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save alert settings to Firestore.');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrepareTestAlert = () => {
    setError(null);
    const targetEmail = draft.recipientEmail.trim();
    if (!isValidAlertEmail(targetEmail)) {
      setError('Enter a valid recipient email address before sending a test alert.');
      return;
    }
    const payload = buildSalesOrderAlertEmailPayload(targetEmail, [], {
      monitoredMailbox: activeMailboxLabel,
      branchLabel,
      isTest: true,
    });
    setTestAlertPayload(payload);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-alert-settings-title"
      >
        <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
          {/* Header */}
          <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  draft.enabled ? 'bg-emerald-600' : 'bg-slate-700'
                }`}
              >
                {draft.enabled ? <BellRing className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
              </div>
              <div>
                <h2 id="order-alert-settings-title" className="font-bold text-base">
                  Sales Order Push-Email Alert Settings
                </h2>
                <p className="text-xs text-slate-300">
                  Configure alerts for incoming POs captured by{' '}
                  <span className="font-mono text-white">{activeMailboxLabel}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close alert settings"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSave} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              {/* Master Toggle Card */}
              <div
                className={`p-4 rounded-2xl border transition-colors ${
                  draft.enabled
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                      <span>Push-Email Alerts for {activeMailboxLabel}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          draft.enabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {draft.enabled ? 'ACTIVE' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">
                      Alert me whenever the <span className="font-mono">{activeMailboxLabel}</span>{' '}
                      monitor captures a new incoming client sales order email.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.enabled}
                    aria-label="Toggle push-email alerts for incoming sales orders"
                    onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                      draft.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        draft.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Delivery Channels */}
              <div
                className={`space-y-4 transition-opacity ${
                  draft.enabled ? 'opacity-100' : 'opacity-60'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Alert Delivery Channels
                </div>

                {/* Email Alert Channel */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                        <Mail className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900">Gmail Push-Email Alert</div>
                        <p className="text-slate-500 mt-0.5">
                          Prepares a formatted PO summary alert email via Gmail whenever new unencoded orders are captured. You always confirm before sending.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.emailAlertsEnabled}
                      aria-label="Toggle Gmail alert dispatch"
                      disabled={!draft.enabled}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          emailAlertsEnabled: !prev.emailAlertsEnabled,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        draft.emailAlertsEnabled && draft.enabled ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          draft.emailAlertsEnabled && draft.enabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Alert Recipient Input */}
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <label
                      htmlFor="alert-recipient-email-input"
                      className="block font-semibold text-slate-700"
                    >
                      Alert Recipient Email Address
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="alert-recipient-email-input"
                        type="email"
                        value={draft.recipientEmail}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, recipientEmail: e.target.value }))
                        }
                        disabled={!draft.enabled || !draft.emailAlertsEnabled}
                        placeholder={userEmail || 'alerts@yourcompany.com'}
                        maxLength={254}
                        className="flex-1 px-3 py-2 bg-slate-50 focus:bg-white border border-slate-300 focus:border-blue-600 rounded-lg font-mono text-xs text-slate-900 outline-none disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={!draft.enabled || !draft.emailAlertsEnabled}
                        onClick={handlePrepareTestAlert}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 border border-slate-300 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5 text-blue-600" />
                        <span>Send Test Alert</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Stored securely in your private Firestore PII profile.</span>
                    </p>
                  </div>
                </div>

                {/* Browser Push Notification Channel */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
                        <Bell className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>Desktop / PWA Push Notification</span>
                          {browserPermission === 'granted' && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              Permitted
                            </span>
                          )}
                          {browserPermission === 'denied' && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                              Blocked
                            </span>
                          )}
                          {browserPermission === 'unsupported' && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                              Unsupported
                            </span>
                          )}
                        </div>
                        <p className="text-slate-500 mt-0.5">
                          Show an instant OS/PWA push notification banner when the monitor detects a newly arrived sales order.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.browserPushEnabled}
                      aria-label="Toggle browser push notifications"
                      disabled={!draft.enabled || browserPermission === 'unsupported'}
                      onClick={() => {
                        void handleToggleBrowserPush();
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        draft.browserPushEnabled && draft.enabled ? 'bg-amber-500' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          draft.browserPushEnabled && draft.enabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Auto-Poll Monitor Interval */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                  <label
                    htmlFor="monitor-interval-select"
                    className="font-bold text-slate-900 flex items-center gap-2"
                  >
                    <Clock className="w-4 h-4 text-indigo-600" />
                    <span>Inbox Monitor Polling Interval</span>
                  </label>
                  <p className="text-slate-500">
                    How often the active ERP session checks{' '}
                    <span className="font-mono">{activeMailboxLabel}</span> for new incoming sales order emails while connected.
                  </p>
                  <select
                    id="monitor-interval-select"
                    value={draft.monitorIntervalMinutes}
                    disabled={!draft.enabled}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        monitorIntervalMinutes: Number(e.target.value) as MonitorIntervalMinutes,
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:border-blue-600 disabled:opacity-60"
                  >
                    {VALID_MONITOR_INTERVALS.map((interval) => (
                      <option key={interval} value={interval}>
                        {INTERVAL_LABELS[interval]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500">
                Synced to your Cloud Firestore user profile
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Alert Settings</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Mandatory Confirmation Dialog before sending test alert email */}
      <ConfirmAlertEmailModal
        isOpen={Boolean(testAlertPayload)}
        payload={testAlertPayload}
        monitoredMailbox={activeMailboxLabel}
        isTestAlert={true}
        onClose={() => setTestAlertPayload(null)}
        onSent={() => {
          onToast?.(`Test push-email alert sent to ${draft.recipientEmail.trim()} via Gmail.`);
        }}
      />
    </>
  );
};
