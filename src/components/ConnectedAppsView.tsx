import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  RefreshCw,
  Search,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  exchangeGmailOAuthCode,
  fetchGmailOfflineAuthUrl,
  fetchGmailRecent,
} from '../lib/api';
import { DEMO_GMAIL_EMAILS } from '../lib/demoData';
import type {
  GmailConnectionStatus,
  GmailEmailPreview,
  KeyStatus,
  ServerConfigStatus,
  VaultKeyId,
} from '../types/workspace';

interface ConnectedAppsViewProps {
  configStatus: ServerConfigStatus | null;
  tavilyStatus: KeyStatus;
  gmailOAuthStatus: GmailConnectionStatus;
  onConnectGmailOAuth: (accessToken: string, emailHint?: string) => Promise<void>;
  onExchangeOfflineCode: () => Promise<void>;
  onDisconnectGmailOAuth: () => Promise<void>;
  onSaveKey: (provider: VaultKeyId, apiKey: string) => Promise<void>;
  onValidateKey: (provider: VaultKeyId) => Promise<void>;
  onRemoveKey: (provider: VaultKeyId) => Promise<void>;
  onAskAboutEmail: (promptText: string) => void;
  onOpenMobileSidebar: () => void;
}

export function ConnectedAppsView({
  configStatus,
  tavilyStatus,
  gmailOAuthStatus,
  onConnectGmailOAuth,
  onExchangeOfflineCode,
  onDisconnectGmailOAuth,
  onSaveKey,
  onValidateKey,
  onRemoveKey,
  onAskAboutEmail,
  onOpenMobileSidebar,
}: ConnectedAppsViewProps) {
  const { theme, toggleTheme } = useTheme();
  const {
    user,
    isDemoMode,
    exitDemoMode,
    gmailAccessToken,
    gmailConnectedEmail,
    gmailConnecting,
    gmailError,
    connectGmail,
    disconnectGmail,
  } = useAuth();

  const [gmailConsentChecked, setGmailConsentChecked] = useState(false);
  const [localGmailErr, setLocalGmailErr] = useState('');
  const [offlineCodeInput, setOfflineCodeInput] = useState('');
  const [exchangingCode, setExchangingCode] = useState(false);
  const [showOfflinePanel, setShowOfflinePanel] = useState(false);

  // Inbox preview
  const [gmailQuery, setGmailQuery] = useState('in:inbox');
  const [emails, setEmails] = useState<GmailEmailPreview[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [emailLoadError, setEmailLoadError] = useState('');

  // Tavily BYOK form state
  const [tavilyInput, setTavilyInput] = useState('');
  const [tavilyBusy, setTavilyBusy] = useState(false);
  const [tavilyFeedback, setTavilyFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isGmailConnected = gmailOAuthStatus.connected || Boolean(gmailAccessToken);
  const activeGmailEmail = gmailOAuthStatus.connected
    ? gmailOAuthStatus.email
    : gmailConnectedEmail || '';
  const gmailLiveAllowed = isDemoMode || Boolean(configStatus?.gmailLiveAccessAllowed);

  const loadInbox = useCallback(
    async (queryStr: string) => {
      if (isDemoMode) {
        const q = queryStr.trim().toLowerCase();
        const filtered =
          !q || q === 'in:inbox'
            ? DEMO_GMAIL_EMAILS
            : q === 'is:unread'
              ? DEMO_GMAIL_EMAILS.filter((m) => m.isUnread)
              : DEMO_GMAIL_EMAILS.filter(
                  (m) =>
                    m.subject.toLowerCase().includes(q) ||
                    m.from.toLowerCase().includes(q) ||
                    m.snippet.toLowerCase().includes(q)
                );
        setEmails(filtered);
        setEmailLoadError('');
        return;
      }
      if (!gmailOAuthStatus.connected && !gmailAccessToken) {
        setEmails([]);
        return;
      }
      if (!gmailLiveAllowed) {
        setEmails([]);
        setEmailLoadError(
          configStatus?.gmailAccessReason ||
            'Public Gmail OAuth access is disabled until Google verification completes.'
        );
        return;
      }
      setLoadingEmails(true);
      setEmailLoadError('');
      try {
        const res = await fetchGmailRecent(gmailAccessToken, queryStr.trim() || 'in:inbox');
        setEmails(res.messages);
      } catch (err) {
        setEmailLoadError(err instanceof Error ? err.message : 'Unable to load Gmail messages.');
      } finally {
        setLoadingEmails(false);
      }
    },
    [
      isDemoMode,
      gmailOAuthStatus.connected,
      gmailAccessToken,
      gmailLiveAllowed,
      configStatus?.gmailAccessReason,
    ]
  );

  useEffect(() => {
    if ((gmailOAuthStatus.connected || gmailAccessToken) && gmailLiveAllowed) {
      void loadInbox('in:inbox');
    } else {
      setEmails([]);
      setEmailLoadError('');
    }
  }, [gmailOAuthStatus.connected, gmailAccessToken, gmailLiveAllowed, loadInbox]);

  const handleOAuthConnect = async () => {
    setLocalGmailErr('');
    if (!gmailLiveAllowed) {
      setLocalGmailErr(
        configStatus?.gmailAccessReason ||
          'Public Gmail OAuth is disabled (ENABLE_PUBLIC_GMAIL_OAUTH=false) pending Google OAuth verification.'
      );
      return;
    }
    if (!gmailConsentChecked) {
      setLocalGmailErr('Please confirm read-only Gmail consent before authorizing Google OAuth.');
      return;
    }
    const token = await connectGmail(user?.email || undefined);
    if (token) {
      try {
        await onConnectGmailOAuth(token, user?.email || undefined);
      } catch (err) {
        setLocalGmailErr(err instanceof Error ? err.message : 'Failed to store encrypted OAuth session.');
      }
    }
  };

  const handleOpenOfflineOAuth = async () => {
    setLocalGmailErr('');
    if (!gmailConsentChecked) {
      setLocalGmailErr('Please confirm read-only Gmail consent first.');
      return;
    }
    try {
      const { url } = await fetchGmailOfflineAuthUrl();
      window.open(url, '_blank', 'noopener,noreferrer');
      setShowOfflinePanel(true);
    } catch (err) {
      setLocalGmailErr(err instanceof Error ? err.message : 'Offline OAuth is not configured on the server.');
    }
  };

  const handleExchangeCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalGmailErr('');
    const code = offlineCodeInput.trim();
    if (code.length < 10) {
      setLocalGmailErr('Paste the authorization code returned by Google OAuth.');
      return;
    }
    setExchangingCode(true);
    try {
      await exchangeGmailOAuthCode(code);
      await onExchangeOfflineCode();
      setOfflineCodeInput('');
      setShowOfflinePanel(false);
    } catch (err) {
      setLocalGmailErr(err instanceof Error ? err.message : 'Failed to exchange authorization code.');
    } finally {
      setExchangingCode(false);
    }
  };

  const handleDisconnectAllGmail = async () => {
    setLocalGmailErr('');
    await onDisconnectGmailOAuth();
    if (gmailAccessToken) {
      await disconnectGmail();
    }
  };

  const handleSaveTavily = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = tavilyInput.trim();
    if (!val) {
      setTavilyFeedback({ type: 'error', text: 'Enter your Tavily API key before saving.' });
      return;
    }
    setTavilyBusy(true);
    setTavilyFeedback(null);
    try {
      await onSaveKey('tavily', val);
      setTavilyInput('');
      setTavilyFeedback({ type: 'success', text: 'Tavily API key validated and encrypted on the server.' });
    } catch (err) {
      setTavilyFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Tavily API key validation failed.',
      });
    } finally {
      setTavilyBusy(false);
    }
  };

  const handleValidateTavily = async () => {
    setTavilyBusy(true);
    setTavilyFeedback(null);
    try {
      await onValidateKey('tavily');
      setTavilyFeedback({ type: 'success', text: 'Stored Tavily API key is valid and active.' });
    } catch (err) {
      setTavilyFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Tavily key validation failed.',
      });
    } finally {
      setTavilyBusy(false);
    }
  };

  const handleRemoveTavily = async () => {
    setTavilyBusy(true);
    setTavilyFeedback(null);
    try {
      await onRemoveKey('tavily');
      setTavilyFeedback({ type: 'success', text: 'Tavily API key removed from vault.' });
    } catch (err) {
      setTavilyFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove Tavily API key.',
      });
    } finally {
      setTavilyBusy(false);
    }
  };

  const isTavilyConnected = tavilyStatus.status === 'connected' || Boolean(configStatus?.tavilyConfigured);
  const isTavilyInvalid = tavilyStatus.status === 'invalid';

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50 dark:bg-[#0B0C10]">
      <header className="h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-[#0B0C10]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="text-sm font-semibold text-slate-900 dark:text-white whitespace-nowrap">
            Connected Apps & External Tools
          </h1>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
        >
          {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 lg:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {isDemoMode && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/20 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-indigo-200">
              <span>
                <strong>Explore Demo Mode:</strong> Displaying synthetic Gmail OAuth previews and simulated Tavily connectivity. Sign in with Google to authorize real accounts.
              </span>
              <button
                type="button"
                onClick={exitDemoMode}
                className="px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          )}

          {/* Compliant Google OAuth Gmail Integration Card (Read-Only Scope Only) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Gmail (Google OAuth Read-Only)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isGmailConnected
                      ? `Authorized as ${activeGmailEmail} · Scope: gmail.readonly`
                      : 'Authorize read-only Gmail access separately from app sign-in via Google OAuth'}
                  </p>
                </div>
              </div>

              {isGmailConnected ? (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    Connected
                  </span>
                  {!isDemoMode && (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectAllGmail()}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                    >
                      Disconnect & Revoke
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {gmailLiveAllowed ? 'Not Connected' : 'Verification Required'}
                </span>
              )}
            </div>

            {!isDemoMode && !gmailLiveAllowed && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Live Public Gmail OAuth Disabled (Feature Flag)</span>
                </div>
                <p className="leading-relaxed">
                  {configStatus?.gmailAccessReason ||
                    'Public Gmail API access is disabled until Google OAuth restricted-scope verification and data-use assessment are complete (ENABLE_PUBLIC_GMAIL_OAUTH=false). Authorized test accounts listed in GMAIL_TEST_USER_EMAILS can connect after sign-in.'}
                </p>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] p-4 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                <Lock className="w-3.5 h-3.5 text-[#5252E8] dark:text-indigo-400" />
                <span>Minimum Read-Only Permission & Encrypted Token Custody</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Uses only <code className="font-mono">https://www.googleapis.com/auth/gmail.readonly</code>, granted explicitly when you authorize Gmail—separate from Google Sign-In. OAuth credentials and offline refresh tokens (when configured) are encrypted server-side with AES-256-GCM and revoked upon disconnection.
              </p>
            </div>

            {!isGmailConnected ? (
              <div className="space-y-4">
                <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gmailConsentChecked}
                    onChange={(e) => setGmailConsentChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-700 accent-[#5252E8]"
                  />
                  <span>
                    I explicitly authorize AI Harness to request read-only Gmail access (<code className="font-mono">gmail.readonly</code>) for inbox queries and my Daily Brief reports.
                  </span>
                </label>

                {(localGmailErr || gmailError || gmailOAuthStatus.errorMessage) && (
                  <div className="flex items-start gap-2 text-xs p-2.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{localGmailErr || gmailError || gmailOAuthStatus.errorMessage}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {configStatus?.offlineOAuthConfigured ? (
                    <button
                      type="button"
                      disabled={!gmailLiveAllowed}
                      onClick={() => void handleOpenOfflineOAuth()}
                      className="text-xs font-medium text-[#5252E8] dark:text-indigo-400 hover:underline disabled:opacity-45 cursor-pointer"
                    >
                      Authorize Offline Refresh Token (Scheduled Briefings)
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Offline refresh requires server <code className="font-mono">GOOGLE_OAUTH_CLIENT_ID</code> &{' '}
                      <code className="font-mono">SECRET</code>.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={gmailConnecting || !gmailLiveAllowed}
                    onClick={() => void handleOAuthConnect()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-45 text-white text-xs font-medium transition-colors cursor-pointer"
                  >
                    {gmailConnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{gmailConnecting ? 'Authorizing...' : 'Connect with Google OAuth'}</span>
                  </button>
                </div>

                {showOfflinePanel && (
                  <form
                    onSubmit={handleExchangeCodeSubmit}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0C10] p-4 space-y-3 text-xs"
                  >
                    <div className="font-medium text-slate-900 dark:text-white">
                      Complete Offline OAuth Code Exchange
                    </div>
                    <input
                      type="text"
                      value={offlineCodeInput}
                      onChange={(e) => setOfflineCodeInput(e.target.value)}
                      placeholder="Paste Google OAuth authorization code..."
                      className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-white dark:bg-[#111318] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowOfflinePanel(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={exchangingCode}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5252E8] text-white font-medium cursor-pointer"
                      >
                        {exchangingCode && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Verify & Encrypt Refresh Token</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={gmailQuery}
                      onChange={(e) => setGmailQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void loadInbox(gmailQuery);
                        }
                      }}
                      placeholder="Filter emails (e.g., in:inbox, is:unread, from:stripe)..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={loadingEmails}
                    onClick={() => void loadInbox(gmailQuery)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#161922] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingEmails ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAskAboutEmail('Summarize my recent and unread emails with key action items.')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white text-xs font-medium cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Summarize Inbox</span>
                  </button>
                </div>

                {emailLoadError && (
                  <div className="flex items-center justify-between gap-3 text-xs p-3 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300">
                    <span>{emailLoadError}</span>
                    {!isDemoMode && (
                      <button
                        type="button"
                        onClick={() => void handleDisconnectAllGmail()}
                        className="px-2.5 py-1 rounded bg-rose-600 text-white font-medium shrink-0 cursor-pointer"
                      >
                        Reconnect
                      </button>
                    )}
                  </div>
                )}

                {loadingEmails ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-[#5252E8]" />
                    <span>Loading emails from {activeGmailEmail}...</span>
                  </div>
                ) : emails.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No messages found for query <code className="font-mono">{gmailQuery || 'in:inbox'}</code>.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {emails.map((email) => (
                      <div
                        key={email.id}
                        className="p-3.5 bg-slate-50/50 dark:bg-[#0B0C10] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            {email.isUnread && (
                              <span className="text-[11px] font-semibold text-[#5252E8] dark:text-indigo-400">
                                Unread
                              </span>
                            )}
                            <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {email.subject}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {email.from} {email.date ? `· ${email.date}` : ''}
                          </div>
                          {email.snippet && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                              {email.snippet}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onAskAboutEmail(
                              `Summarize and extract details from my email "${email.subject}" from ${email.from}.`
                            )
                          }
                          className="shrink-0 self-start px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#5252E8] text-xs font-medium text-[#5252E8] dark:text-indigo-400 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Ask AI
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tavily Web Search Card (BYOK API Connection) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Tavily Web Search</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Automatic live web search for recent news, headlines, and real-time facts
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  isTavilyConnected
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : isTavilyInvalid
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {isTavilyConnected ? 'Connected' : isTavilyInvalid ? 'Invalid Key' : 'Setup Required'}
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Connect your Tavily API key below. When chat web search is set to <strong>Auto</strong>, asking questions like <em>&ldquo;What is the recent news?&rdquo;</em> automatically searches the live web and cites sources.
            </p>

            <form onSubmit={handleSaveTavily} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="tavily-key-input" className="font-medium text-slate-700 dark:text-slate-300">
                    Tavily API Key
                  </label>
                  {tavilyStatus.keyHint && (
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Stored: {tavilyStatus.keyHint}
                    </span>
                  )}
                </div>
                <input
                  id="tavily-key-input"
                  type="password"
                  autoComplete="off"
                  value={tavilyInput}
                  onChange={(e) => setTavilyInput(e.target.value)}
                  placeholder={
                    tavilyStatus.status !== 'disconnected'
                      ? 'Enter new Tavily key to replace stored credential...'
                      : 'tvly-...'
                  }
                  className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#5252E8]"
                />
              </div>

              {(tavilyFeedback || tavilyStatus.errorMessage) && (
                <div
                  className={`flex items-start gap-2 text-xs p-2.5 rounded-lg border ${
                    tavilyFeedback?.type === 'success'
                      ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {tavilyFeedback?.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{tavilyFeedback?.text || tavilyStatus.errorMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <a
                  href="https://app.tavily.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#5252E8] dark:text-indigo-400 hover:underline"
                >
                  <span>Get a free Tavily API key</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={tavilyBusy || isDemoMode}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {tavilyBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{tavilyStatus.status !== 'disconnected' ? 'Update Key' : 'Save Key'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={tavilyBusy || isDemoMode || tavilyStatus.status === 'disconnected'}
                    onClick={() => void handleValidateTavily()}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#161922] disabled:opacity-40 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    Validate
                  </button>
                  <button
                    type="button"
                    disabled={tavilyBusy || isDemoMode || tavilyStatus.status === 'disconnected'}
                    onClick={() => void handleRemoveTavily()}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 text-xs font-medium text-slate-600 dark:text-slate-400 transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
