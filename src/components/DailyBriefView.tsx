import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Info,
  Loader2,
  Mail,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type {
  BriefScheduleConfig,
  DailyBriefReport,
  GmailConnectionStatus,
  KeyStatus,
  ProviderId,
  ServerConfigStatus,
  VaultKeyId,
} from '../types/workspace';

interface DailyBriefViewProps {
  isDemoMode: boolean;
  onExitDemo: () => void;
  briefs: DailyBriefReport[];
  schedule: BriefScheduleConfig;
  gmailStatus: GmailConnectionStatus;
  configStatus: ServerConfigStatus | null;
  keyStatuses: Record<VaultKeyId, KeyStatus>;
  defaultProvider: ProviderId;
  defaultModel: string;
  generating: boolean;
  briefError: string;
  onGenerateToday: () => Promise<void>;
  onSaveSchedule: (
    patch: Partial<Pick<BriefScheduleConfig, 'enabled' | 'timeHHMM' | 'timezone' | 'recurringConsent'>>
  ) => Promise<void>;
  onNavigateToApps: () => void;
  onNavigateToSettings: () => void;
  onOpenMobileSidebar: () => void;
}

function formatExecutedTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Time N/A';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatInrCost(report: DailyBriefReport, isDemoMode: boolean): string {
  if (isDemoMode) return 'Cost ₹0.00 (Demo)';
  if (!report.costAvailable || typeof report.estimatedCostInr !== 'number') return 'Cost N/A';
  const val = report.estimatedCostInr;
  return `Est. ₹${val < 0.01 ? val.toFixed(4) : val.toFixed(2)}`;
}

function formatTokens(report: DailyBriefReport, isDemoMode: boolean): string {
  if (isDemoMode || report.tokenSource === 'unavailable') return 'Tokens N/A';
  const count = typeof report.totalTokens === 'number' ? report.totalTokens : report.tokenCount;
  if (!count || count <= 0) return 'Tokens N/A';
  return `${count.toLocaleString()} tokens`;
}

export function DailyBriefView({
  isDemoMode,
  onExitDemo,
  briefs,
  schedule,
  gmailStatus,
  configStatus,
  keyStatuses,
  defaultProvider,
  defaultModel,
  generating,
  briefError,
  onGenerateToday,
  onSaveSchedule,
  onNavigateToApps,
  onNavigateToSettings,
  onOpenMobileSidebar,
}: DailyBriefViewProps) {
  const { theme, toggleTheme } = useTheme();

  const sortedBriefs = useMemo(
    () => [...briefs].sort((a, b) => b.briefDate.localeCompare(a.briefDate)),
    [briefs]
  );

  const [selectedDate, setSelectedDate] = useState<string>(sortedBriefs[0]?.briefDate || '');
  const [skippedExpanded, setSkippedExpanded] = useState(false);

  // Local draft schedule controls
  const [schedEnabled, setSchedEnabled] = useState(schedule.enabled);
  const [schedTime, setSchedTime] = useState(schedule.timeHHMM || '07:00');
  const [schedTz, setSchedTz] = useState(
    schedule.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [schedConsent, setSchedConsent] = useState(schedule.recurringConsent);
  const [savingSched, setSavingSched] = useState(false);
  const [schedFeedback, setSchedFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setSchedEnabled(schedule.enabled);
    setSchedTime(schedule.timeHHMM || '07:00');
    setSchedTz(schedule.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    setSchedConsent(schedule.recurringConsent);
  }, [schedule]);

  useEffect(() => {
    if (sortedBriefs.length === 0) {
      setSelectedDate('');
    } else if (!selectedDate || !sortedBriefs.some((b) => b.briefDate === selectedDate)) {
      setSelectedDate(sortedBriefs[0].briefDate);
    }
  }, [sortedBriefs, selectedDate]);

  const activeBrief = useMemo(
    () => sortedBriefs.find((b) => b.briefDate === selectedDate) ?? sortedBriefs[0] ?? null,
    [sortedBriefs, selectedDate]
  );

  const todayLocalDate = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: schedTz || 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const map: Record<string, string> = {};
      for (const p of parts) map[p.type] = p.value;
      return `${map.year}-${map.month}-${map.day}`;
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [schedTz]);

  const todayReportExists = sortedBriefs.some(
    (b) => b.briefDate === todayLocalDate && (b.status === 'ready' || b.status === 'no_emails')
  );

  const defaultKeyReady = keyStatuses[defaultProvider]?.status === 'connected';
  const gmailLiveAllowed = Boolean(configStatus?.gmailLiveAccessAllowed);

  const handleSaveScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedFeedback(null);
    if (schedEnabled && !schedConsent) {
      setSchedFeedback({
        type: 'error',
        text: 'Please confirm explicit recurring API consumption consent before enabling scheduled briefings.',
      });
      return;
    }
    setSavingSched(true);
    try {
      await onSaveSchedule({
        enabled: schedEnabled,
        timeHHMM: schedTime,
        timezone: schedTz,
        recurringConsent: schedConsent,
      });
      setSchedFeedback({ type: 'success', text: 'Daily Brief schedule preferences saved.' });
    } catch (err) {
      setSchedFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update schedule settings.',
      });
    } finally {
      setSavingSched(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50 dark:bg-[#0B0C10]">
      {/* Header */}
      <header className="h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-[#0B0C10]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <CalendarCheck className="w-4 h-4 text-[#5252E8] dark:text-indigo-400 shrink-0" />
            <h1 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Daily Brief
            </h1>
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
              · Read-Only Morning Report
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {sortedBriefs.length > 0 && (
            <select
              aria-label="Select briefing date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#5252E8] cursor-pointer"
            >
              {sortedBriefs.map((b) => (
                <option key={b.briefDate} value={b.briefDate}>
                  {b.briefDate} ({b.status === 'no_emails' ? '0 emails' : `${b.emailsAnalysed} emails`})
                </option>
              ))}
            </select>
          )}

          {!isDemoMode && !todayReportExists && (
            <button
              type="button"
              disabled={generating || !gmailStatus.connected || !defaultKeyReady}
              onClick={() => void onGenerateToday()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-45 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{generating ? 'Generating...' : 'Generate Today'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Dark' : 'Light'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {isDemoMode && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/20 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-indigo-200">
              <span>
                <strong>Explore Demo Mode:</strong> Viewing synthetic Daily Brief fixtures (including deduplicated payments, refunds, and a 0-email day where LLM execution was skipped). Sign in with Google to configure live reports.
              </span>
              <button
                type="button"
                onClick={onExitDemo}
                className="px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          )}

          {!isDemoMode && (!gmailLiveAllowed || !gmailStatus.connected || !defaultKeyReady) && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-2">
              <div className="font-semibold flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0" />
                <span>Setup Status for Live Daily Briefings</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="leading-relaxed">
                  {!gmailLiveAllowed
                    ? configStatus?.gmailAccessReason ||
                      'Public Gmail OAuth access is disabled behind ENABLE_PUBLIC_GMAIL_OAUTH=false until Google verification completes.'
                    : !gmailStatus.connected
                      ? 'Connect your Gmail account via read-only Google OAuth in Connected Apps to analyze the past 24 hours.'
                      : `Add a valid ${defaultProvider.toUpperCase()} API key in Settings & API Keys for your default model (${defaultModel}).`}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {!gmailStatus.connected && (
                    <button
                      type="button"
                      onClick={onNavigateToApps}
                      className="px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium cursor-pointer"
                    >
                      Connected Apps
                    </button>
                  )}
                  {!defaultKeyReady && (
                    <button
                      type="button"
                      onClick={onNavigateToSettings}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-600/50 font-medium cursor-pointer"
                    >
                      Settings & API Keys
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {briefError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 p-4 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{briefError}</span>
            </div>
          )}

          {/* Active Saved Report (Read-Only, Never Regenerates on Open) */}
          {activeBrief ? (
            <div className="space-y-6">
              {/* Report Title & Shared Usage Metering Bar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[#5252E8] dark:text-indigo-400">
                      Saved In-App Daily Brief · {activeBrief.briefDate} ({activeBrief.timezone})
                    </div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
                      {activeBrief.title}
                    </h2>
                  </div>
                  <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {activeBrief.status === 'no_emails'
                        ? '0 Eligible Emails (LLM Skipped)'
                        : 'Saved · Read-Only'}
                    </span>
                  </div>
                </div>

                {/* Metrics Strip */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  <span>{activeBrief.model}</span>
                  <span>|</span>
                  <span>{formatExecutedTimestamp(activeBrief.executedAtIso)}</span>
                  <span>|</span>
                  <span>{activeBrief.emailsAnalysed} emails analysed</span>
                  <span>|</span>
                  <span>{activeBrief.skippedCount} skipped</span>
                  <span>|</span>
                  <span>{(activeBrief.latencyMs / 1000).toFixed(1)}s</span>
                  <span>|</span>
                  <span>{formatTokens(activeBrief, isDemoMode)}</span>
                  <span>|</span>
                  <span>{formatInrCost(activeBrief, isDemoMode)}</span>
                </div>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Emails Analysed', value: activeBrief.kpis.totalEmails },
                  { label: 'Important Emails', value: activeBrief.kpis.importantEmails },
                  { label: 'Required Actions', value: activeBrief.kpis.requiredActions },
                  { label: 'Detected Payments', value: activeBrief.kpis.detectedPayments },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-4"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
                    <div className="text-2xl font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* 1. Executive Summary */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  1. Executive Summary
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeBrief.executiveSummary}
                </p>
              </section>

              {/* 2. Important Emails & Required Actions */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  2. Important Emails & Required Actions
                </h3>
                {activeBrief.importantEmails.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No urgent or action-required emails detected in this window.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeBrief.importantEmails.map((item, idx) => (
                      <div
                        key={`${item.reference.messageId}-${idx}`}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0C10] p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="text-sm font-medium text-slate-900 dark:text-white">
                            {item.title}
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              item.importance === 'high'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {item.importance === 'high' ? 'High Priority' : 'Medium Priority'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {item.summary}
                        </p>
                        {(item.requiredAction || item.deadline) && (
                          <div className="text-xs text-slate-700 dark:text-slate-200 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                            {item.requiredAction && (
                              <span>
                                <strong>Action:</strong> {item.requiredAction}
                              </span>
                            )}
                            {item.deadline && (
                              <span>
                                <strong>Deadline:</strong> {item.deadline}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                          Ref: {item.reference.subject} · {item.reference.from} ({item.reference.date || item.reference.messageId})
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 3. Financial Updates */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      3. Financial Updates
                    </h3>
                  </div>
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {activeBrief.financialUpdates.disclaimer || 'Email-derived, not verified bank transactions'}
                  </span>
                </div>

                {activeBrief.financialUpdates.deduplicatedDuplicatesCount > 0 && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                    Programmatic deduplication merged{' '}
                    <strong>{activeBrief.financialUpdates.deduplicatedDuplicatesCount}</strong>{' '}
                    duplicate payment notification(s) and separated refunds from charges.
                  </div>
                )}

                {activeBrief.financialUpdates.totalsByCurrency.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeBrief.financialUpdates.totalsByCurrency.map((tot) => (
                      <div
                        key={tot.currency}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Programmatic Summary ({tot.currency})
                        </div>
                        <div className="grid grid-cols-2 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
                          <span>Payments: {tot.currency} {tot.paymentsTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          <span>Refunds: {tot.currency} {tot.refundsTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          <span>Insurance: {tot.currency} {tot.insuranceTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                          <span>Subscriptions: {tot.currency} {tot.subscriptionsTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="pt-1 border-t border-slate-200 dark:border-slate-800 font-medium text-slate-900 dark:text-white tabular-nums">
                          Net Outflow: {tot.currency} {tot.netOutflow.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(
                  [
                    { label: 'Payments', list: activeBrief.financialUpdates.payments, tone: 'text-slate-900 dark:text-white' },
                    { label: 'Refunds', list: activeBrief.financialUpdates.refunds, tone: 'text-emerald-600 dark:text-emerald-400' },
                    { label: 'Insurance', list: activeBrief.financialUpdates.insurance, tone: 'text-slate-900 dark:text-white' },
                    { label: 'Subscriptions', list: activeBrief.financialUpdates.subscriptions, tone: 'text-slate-900 dark:text-white' },
                  ] as const
                ).map((bucket) =>
                  bucket.list.length > 0 ? (
                    <div key={bucket.label} className="space-y-2">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {bucket.label} ({bucket.list.length})
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {bucket.list.map((fin, idx) => (
                          <div
                            key={`${fin.reference.messageId}-${idx}`}
                            className="p-3 bg-slate-50/40 dark:bg-[#0B0C10] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-medium text-slate-900 dark:text-white">
                                {fin.merchant}
                                {fin.duplicateCount > 1 && (
                                  <span className="ml-2 text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                                    ({fin.duplicateCount} alerts merged)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                Ref: {fin.reference.subject} · {fin.reference.from}
                              </div>
                            </div>
                            <div className={`font-mono font-semibold shrink-0 tabular-nums ${bucket.tone}`}>
                              {fin.kind === 'refund' ? '+' : ''}
                              {fin.currency} {fin.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null
                )}

                {activeBrief.financialUpdates.payments.length === 0 &&
                  activeBrief.financialUpdates.refunds.length === 0 &&
                  activeBrief.financialUpdates.insurance.length === 0 &&
                  activeBrief.financialUpdates.subscriptions.length === 0 && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No payment, refund, insurance, or subscription amounts found in this 24-hour window.
                    </p>
                  )}
              </section>

              {/* 4. Career Opportunities & Recruiter Communications */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    4. Career Opportunities & Recruiter Communications
                  </h3>
                </div>
                {activeBrief.careerOpportunities.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No recruiter or career communications detected.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeBrief.careerOpportunities.map((c, idx) => (
                      <div
                        key={`${c.reference.messageId}-${idx}`}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0C10] p-3.5 text-xs space-y-1.5"
                      >
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {c.organization} — {c.roleOrTopic}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{c.summary}</p>
                        {c.nextStep && (
                          <div className="text-slate-700 dark:text-slate-200">
                            <strong>Next Step:</strong> {c.nextStep}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          Ref: {c.reference.subject} · {c.reference.from}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 5. Upcoming Events & Deadlines */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    5. Upcoming Events & Deadlines
                  </h3>
                </div>
                {activeBrief.upcomingEvents.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No upcoming events or explicit deadlines extracted from emails.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeBrief.upcomingEvents.map((ev, idx) => (
                      <div
                        key={`${ev.reference.messageId}-${idx}`}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0C10] p-3.5 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{ev.title}</span>
                          <span className="font-mono text-[11px] text-[#5252E8] dark:text-indigo-300">
                            {ev.whenLabel || 'Date not stated'}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{ev.summary}</p>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          Ref: {ev.reference.subject} · {ev.reference.from}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 6. Inbox Categorisation & Email Counts */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    6. Inbox Categorisation & Email Counts
                  </h3>
                </div>
                {activeBrief.categories.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No categories recorded for this briefing.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {activeBrief.categories.map((cat) => (
                      <div
                        key={cat.category}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] p-3 text-xs"
                      >
                        <div className="font-medium text-slate-700 dark:text-slate-200 truncate">
                          {cat.category}
                        </div>
                        <div className="text-base font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
                          {cat.count}
                          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                            ({cat.unreadCount} unread)
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Skipped Emails Disclosure */}
              {activeBrief.skippedEmails.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-5 space-y-3">
                  <button
                    type="button"
                    onClick={() => setSkippedExpanded((v) => !v)}
                    className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span>
                        Excluded & Skipped Emails Disclosed ({activeBrief.skippedEmails.length}) — Spam, Trash, OTPs & Security Codes
                      </span>
                    </div>
                    {skippedExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </button>

                  {skippedExpanded && (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {activeBrief.skippedEmails.map((sk, idx) => (
                        <div key={`${sk.id}-${idx}`} className="p-3 text-xs bg-slate-50/50 dark:bg-[#0B0C10] space-y-0.5">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{sk.subject}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {sk.from} · {sk.detail}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-10 text-center space-y-3">
              <CalendarCheck className="w-8 h-8 text-[#5252E8] dark:text-indigo-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                No Daily Brief saved yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                Generate your first read-only morning briefing once Gmail read-only OAuth is authorized and your default provider API key is configured.
              </p>
            </div>
          )}

          {/* Scheduling & Explicit Recurring API Consent */}
          <form
            onSubmit={handleSaveScheduleSubmit}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#5252E8] dark:text-indigo-400" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Daily Brief Schedule & Consent
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Default: 7:00 AM in your timezone · Delivered inside the application only
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isDemoMode}
                  checked={schedEnabled}
                  onChange={(e) => setSchedEnabled(e.target.checked)}
                  className="accent-[#5252E8]"
                />
                <span>Enable daily briefing</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="brief-time" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Briefing Time
                </label>
                <input
                  id="brief-time"
                  type="time"
                  disabled={isDemoMode}
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="brief-tz" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Timezone (IANA)
                </label>
                <input
                  id="brief-tz"
                  type="text"
                  disabled={isDemoMode}
                  value={schedTz}
                  onChange={(e) => setSchedTz(e.target.value)}
                  placeholder="Asia/Kolkata"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                disabled={isDemoMode}
                checked={schedConsent}
                onChange={(e) => setSchedConsent(e.target.checked)}
                className="mt-0.5 accent-[#5252E8]"
              />
              <span>
                I explicitly consent to recurring daily API consumption using my own BYOK{' '}
                <strong>{defaultProvider}</strong> key ({defaultModel}) when eligible non-OTP emails arrive in the previous 24 hours.
              </span>
            </label>

            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Background 7:00 AM execution requires deployed Google Cloud Scheduler (targeting{' '}
              <code className="font-mono">/api/scheduler/daily-brief</code> with{' '}
              <code className="font-mono">SCHEDULER_SECRET</code>) plus offline Google OAuth refresh tokens.
            </div>

            {schedFeedback && (
              <div
                className={`text-xs p-2.5 rounded-lg border ${
                  schedFeedback.type === 'success'
                    ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300'
                }`}
              >
                {schedFeedback.text}
              </div>
            )}

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={savingSched || isDemoMode}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-45 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {savingSched && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Schedule Preferences</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
