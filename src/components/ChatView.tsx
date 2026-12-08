import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Mail,
  Menu,
  Moon,
  Paperclip,
  RefreshCw,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type {
  ChatMessage,
  CitationItem,
  DocumentRecord,
  GmailConnectionStatus,
  KeyStatus,
  MessageAttachment,
  ModelOption,
  ProviderId,
  ServerConfigStatus,
  VaultKeyId,
  WebSearchMode,
} from '../types/workspace';
import { MarkdownRenderer } from './MarkdownRenderer';

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

interface ChatViewProps {
  isDemoMode?: boolean;
  onExitDemo?: () => void;
  messages: ChatMessage[];
  streamingText: string;
  streamingStatus: string;
  streamingTools: string[];
  streamingCitations: CitationItem[];
  isStreaming: boolean;
  chatError: string;
  uploadError: string;
  provider: ProviderId;
  model: string;
  modelsByProvider: Record<ProviderId, ModelOption[]>;
  keyStatuses: Record<VaultKeyId, KeyStatus>;
  configStatus: ServerConfigStatus | null;
  webSearchMode: WebSearchMode;
  gmailToolEnabled: boolean;
  gmailOAuthStatus: GmailConnectionStatus;
  gmailConnectedEmail: string | null;
  gmailConnecting: boolean;
  gmailError: string;
  attachedDocs: DocumentRecord[];
  uploadingAttachment: boolean;
  onChangeModel: (provider: ProviderId, model: string) => void;
  onChangeWebSearchMode: (mode: WebSearchMode) => void;
  onToggleGmailTool: () => void;
  onConnectGmailOAuthQuick: () => Promise<void>;
  onAttachFile: (file: File, scope: 'temporary' | 'permanent') => Promise<void>;
  onRemoveAttachedDoc: (docId: string) => void;
  onSendMessage: (text: string, gmailRequested: boolean) => Promise<void>;
  onStopGeneration: () => void;
  onRegenerateLast: () => Promise<void>;
  onNavigateToKeys: () => void;
  onNavigateToApps: () => void;
  onOpenMobileSidebar: () => void;
}

function renderCitationItem(cit: CitationItem, keySuffix: string | number) {
  if (cit.type === 'web') {
    return (
      <a
        key={`${cit.id}-${keySuffix}`}
        href={/^https?:\/\//i.test(cit.source) ? cit.source : '#'}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#5252E8] dark:text-indigo-400 hover:underline truncate max-w-[240px]"
      >
        [{cit.id}] {cit.title}
      </a>
    );
  }
  if (cit.type === 'gmail') {
    return (
      <span
        key={`${cit.id}-${keySuffix}`}
        className="text-slate-700 dark:text-slate-300 text-[11px] truncate max-w-[280px]"
      >
        [Mail] {cit.title} · {cit.source}
      </span>
    );
  }
  return (
    <span
      key={`${cit.id}-${keySuffix}`}
      className="text-slate-700 dark:text-slate-300 font-mono text-[11px]"
    >
      [Doc] {cit.title} · {cit.source}
    </span>
  );
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
};

function formatMessageDateTime(executedAtIso?: string, createdAt?: unknown): string {
  let date: Date | null = null;
  if (executedAtIso) {
    const parsed = new Date(executedAtIso);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date && createdAt) {
    if (
      typeof createdAt === 'object' &&
      createdAt !== null &&
      'toDate' in createdAt &&
      typeof (createdAt as { toDate: () => Date }).toDate === 'function'
    ) {
      date = (createdAt as { toDate: () => Date }).toDate();
    } else if (typeof createdAt === 'number') {
      const parsed = new Date(createdAt);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    } else if (typeof createdAt === 'string') {
      const parsed = new Date(createdAt);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }
  }
  if (!date) return 'Time N/A';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatMessageTokens(msg: ChatMessage, isDemoMode: boolean): string {
  if (isDemoMode || msg.tokenSource === 'unavailable') return 'Tokens N/A';
  const count =
    typeof msg.totalTokens === 'number'
      ? msg.totalTokens
      : msg.tokenSource === 'reported'
        ? msg.tokenCount
        : msg.tokenCount > 0
          ? msg.tokenCount
          : null;
  if (count === null || count <= 0) return 'Tokens N/A';
  return `${count.toLocaleString()} tokens`;
}

function formatMessageCostInr(msg: ChatMessage, isDemoMode: boolean): string {
  if (isDemoMode) return 'Cost ₹0.00 (Demo)';
  if (!msg.costAvailable || typeof msg.estimatedCostInr !== 'number') return 'Cost N/A';
  const inr = msg.estimatedCostInr;
  return `Est. ₹${inr < 0.01 ? inr.toFixed(4) : inr.toFixed(2)}`;
}

export function ChatView({
  isDemoMode = false,
  onExitDemo,
  messages,
  streamingText,
  streamingStatus,
  streamingTools,
  streamingCitations,
  isStreaming,
  chatError,
  uploadError,
  provider,
  model,
  modelsByProvider,
  keyStatuses,
  configStatus,
  webSearchMode,
  gmailToolEnabled,
  gmailOAuthStatus,
  gmailConnectedEmail,
  gmailConnecting,
  gmailError,
  attachedDocs,
  uploadingAttachment,
  onChangeModel,
  onChangeWebSearchMode,
  onToggleGmailTool,
  onConnectGmailOAuthQuick,
  onAttachFile,
  onRemoveAttachedDoc,
  onSendMessage,
  onStopGeneration,
  onRegenerateLast,
  onNavigateToKeys,
  onNavigateToApps,
  onOpenMobileSidebar,
}: ChatViewProps) {
  const { theme, toggleTheme } = useTheme();
  const [input, setInput] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [gmailPopoverOpen, setGmailPopoverOpen] = useState(false);
  const [quickGmailConsent, setQuickGmailConsent] = useState(false);
  const [quickGmailBusy, setQuickGmailBusy] = useState(false);
  const [quickGmailErr, setQuickGmailErr] = useState('');
  const [localUploadErr, setLocalUploadErr] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingUploadScope = useRef<'temporary' | 'permanent'>('temporary');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText, isStreaming]);

  const connectedCount =
    (keyStatuses.openai.status === 'connected' ? 1 : 0) +
    (keyStatuses.gemini.status === 'connected' ? 1 : 0) +
    (keyStatuses.anthropic.status === 'connected' ? 1 : 0) +
    (keyStatuses.tavily.status === 'connected' ? 1 : 0);

  const tavilyReady =
    keyStatuses.tavily.status === 'connected' || Boolean(configStatus?.tavilyConfigured);

  const activeGmailEmail = gmailOAuthStatus.connected
    ? gmailOAuthStatus.email
    : gmailConnectedEmail || '';
  const isGmailConnected = Boolean(activeGmailEmail);
  const gmailLiveAllowed = isDemoMode || Boolean(configStatus?.gmailLiveAccessAllowed);

  const activeProviderModels = modelsByProvider[provider] || [];
  const activeModelObj = activeProviderModels.find((m) => m.id === model);
  const activeModelLabel = activeModelObj?.name || model;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    await onSendMessage(trimmed, gmailToolEnabled);
  };

  const handleCopyMessage = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const triggerFilePicker = (scope: 'temporary' | 'permanent') => {
    pendingUploadScope.current = scope;
    setAttachMenuOpen(false);
    setLocalUploadErr('');
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalUploadErr('');
    if (file.size > MAX_FILE_BYTES) {
      setLocalUploadErr('File exceeds the 20 MB maximum upload limit.');
      return;
    }
    await onAttachFile(file, pendingUploadScope.current);
  };

  const handleQuickGmailConnect = async () => {
    setQuickGmailErr('');
    if (!gmailLiveAllowed) {
      setQuickGmailErr(
        configStatus?.gmailAccessReason ||
          'Public Gmail OAuth is disabled (ENABLE_PUBLIC_GMAIL_OAUTH=false) pending Google OAuth verification.'
      );
      return;
    }
    if (!quickGmailConsent) {
      setQuickGmailErr('Confirm read-only Gmail consent first.');
      return;
    }
    setQuickGmailBusy(true);
    try {
      await onConnectGmailOAuthQuick();
      setGmailPopoverOpen(false);
    } catch (err) {
      setQuickGmailErr(err instanceof Error ? err.message : 'Gmail OAuth authorization failed.');
    } finally {
      setQuickGmailBusy(false);
    }
  };

  const starterPrompts = [
    'What is the recent news in technology and world events today?',
    'Write a TypeScript rate-limiter utility with unit test cases',
    'Summarize my recent emails or uploaded Knowledge Base documents',
  ];

  const isSelectedProviderConnected = keyStatuses[provider].status === 'connected';
  const composerUploadError = localUploadErr || uploadError;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50 dark:bg-[#0B0C10]">
      {/* Top Bar */}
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

          {/* Model Selection Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setModelMenuOpen((v) => !v)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{activeModelLabel}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400 capitalize">{provider}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {modelMenuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setModelMenuOpen(false)} />
                <div className="absolute left-0 mt-2 w-80 max-h-[70vh] overflow-y-auto z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] shadow-xl p-2 space-y-3">
                  {(['gemini', 'openai', 'anthropic'] as const).map((prov) => {
                    const isReady = keyStatuses[prov].status === 'connected';
                    const list = modelsByProvider[prov] || [];
                    return (
                      <div key={prov} className="space-y-1">
                        <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <span>{PROVIDER_LABELS[prov]}</span>
                          <span className={isReady ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {isReady ? 'Connected' : 'Key Required'}
                          </span>
                        </div>
                        {list.map((m) => {
                          const selected = provider === prov && model === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                onChangeModel(prov, m.id);
                                setModelMenuOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#5252E8]/10 text-[#5252E8] dark:text-indigo-300'
                                  : 'hover:bg-slate-100 dark:hover:bg-[#161922] text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium truncate">{m.name}</span>
                                {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {m.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onNavigateToKeys}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {connectedCount === 0
                ? 'Connect API Keys'
                : `${connectedCount} ${connectedCount === 1 ? 'Key' : 'Keys'} Connected`}
            </span>
          </button>
        </div>

        {/* Theme Switch */}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111318] text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#161922] transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
      </header>

      {/* Demo Mode Banner */}
      {isDemoMode && (
        <div className="px-4 lg:px-6 py-2 bg-indigo-50/80 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-500/20 flex items-center justify-between gap-4 text-xs text-slate-700 dark:text-indigo-200">
          <span>
            <strong>Demo Mode:</strong> Exploring synthetic workspace data (no live API calls or personal data).
          </span>
          {onExitDemo && (
            <button
              type="button"
              onClick={onExitDemo}
              className="px-3 py-1 rounded-md bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      )}

      {/* Missing Key Banner for Selected Provider */}
      {!isDemoMode && !isSelectedProviderConnected && (
        <div className="px-4 lg:px-6 py-2.5 bg-amber-50 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-500/20 flex items-center justify-between gap-4 text-xs text-amber-800 dark:text-amber-300">
          <span>
            No active <strong>{PROVIDER_LABELS[provider]}</strong> API key connected. Add your key to send messages with {activeModelLabel}.
          </span>
          <button
            type="button"
            onClick={onNavigateToKeys}
            className="px-3 py-1 rounded-md bg-amber-600 text-white font-medium hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Configure Key
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 lg:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.length === 0 && !isStreaming && (
            <div className="py-12 text-center space-y-6">
              <div className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
                  Ready when you are
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Chat using your own OpenAI, Gemini, or Anthropic Claude credentials, attach PDFs up to 20 MB, search recent web news with Tavily, or read your connected Gmail inbox.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendMessage(prompt, gmailToolEnabled)}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] hover:border-[#5252E8]/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            const isLastAssistant = !isUser && idx === messages.length - 1;

            if (isUser) {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161922] px-4 py-3 space-y-2">
                    <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </p>
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {msg.attachments.map((att: MessageAttachment) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 px-2 py-1 rounded-md"
                          >
                            <FileText className="w-3 h-3 text-[#5252E8] dark:text-indigo-400" />
                            <span>{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            const durationText =
              msg.latencyMs > 0 ? `${(msg.latencyMs / 1000).toFixed(1)}s` : 'Duration N/A';
            const dateTimeText = formatMessageDateTime(msg.executedAtIso, msg.createdAt);
            const tokensText = formatMessageTokens(msg, isDemoMode);
            const costText = formatMessageCostInr(msg, isDemoMode);

            return (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-5 space-y-4"
              >
                {/* Assistant Header */}
                {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-100 dark:border-slate-800/80">
                    <span className="text-[#5252E8] dark:text-indigo-400 font-medium">
                      Tools: {msg.toolsUsed.join(' + ')}
                    </span>
                  </div>
                )}

                <MarkdownRenderer content={msg.content} />

                {/* Citations / Sources */}
                {msg.citations && msg.citations.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Sources:</span>
                    {msg.citations.map((cit, i) => renderCitationItem(cit, `${msg.id}-${i}`))}
                  </div>
                )}

                {/* Execution Metadata & Response Actions */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div
                    className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400"
                    data-testid="response-metadata"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{msg.model}</span>
                    <span aria-hidden="true">|</span>
                    <span>{dateTimeText}</span>
                    <span aria-hidden="true">|</span>
                    <span>{durationText}</span>
                    <span aria-hidden="true">|</span>
                    <span>{tokensText}</span>
                    <span aria-hidden="true">|</span>
                    <span>{costText}</span>
                  </div>

                  <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.id, msg.content)}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    {isLastAssistant && !isStreaming && (
                      <button
                        type="button"
                        onClick={() => void onRegenerateLast()}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Regenerate</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Live Streaming Card */}
          {isStreaming && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{activeModelLabel}</span>
                  {streamingTools.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#5252E8] dark:text-indigo-400 font-medium">
                        {streamingTools.join(' + ')}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5252E8]" />
                  <span>{streamingStatus || 'Generating...'}</span>
                </div>
              </div>

              {streamingText ? (
                <MarkdownRenderer content={streamingText} />
              ) : (
                <div className="py-2 text-xs text-slate-500 dark:text-slate-400">
                  {streamingStatus || 'Waiting for first token...'}
                </div>
              )}

              {streamingCitations.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Sources:</span>
                  {streamingCitations.map((cit, i) => renderCitationItem(cit, `stream-${i}`))}
                </div>
              )}
            </div>
          )}

          {/* Error Banner */}
          {chatError && (
            <div className="flex items-start gap-2.5 p-4 rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-medium">Request could not be completed</div>
                <p>{chatError}</p>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="px-4 lg:px-6 pb-4 pt-2 shrink-0">
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl mx-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-3 space-y-2.5"
        >
          {/* Upload error right inside composer so user always sees it */}
          {composerUploadError && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{composerUploadError}</span>
            </div>
          )}

          {/* Attached Temporary / Active Conversation Docs */}
          {attachedDocs.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachedDocs.map((docItem) => (
                <div
                  key={docItem.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300"
                >
                  <FileText className="w-3.5 h-3.5 text-[#5252E8] dark:text-indigo-400" />
                  <span className="truncate max-w-[180px]">{docItem.name}</span>
                  <span className="text-[11px] text-slate-400">
                    ({docItem.scope === 'temporary' ? 'Chat only' : 'KB'})
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveAttachedDoc(docItem.id)}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    aria-label="Remove attachment"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="Ask anything, get recent news automatically, or query your emails & PDFs..."
            className="w-full resize-none bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none max-h-40"
          />

          {/* Composer Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/70">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,application/pdf"
                className="hidden"
                onChange={handleFileSelected}
              />

              {/* Attach Menu */}
              <div className="relative">
                <button
                  type="button"
                  disabled={uploadingAttachment}
                  onClick={() => setAttachMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#161922] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {uploadingAttachment ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5" />
                  )}
                  <span>{uploadingAttachment ? 'Indexing...' : 'Attach'}</span>
                </button>

                {attachMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setAttachMenuOpen(false)} />
                    <div className="absolute bottom-full left-0 mb-2 w-64 z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] shadow-xl p-1.5 space-y-1">
                      <button
                        type="button"
                        onClick={() => triggerFilePicker('temporary')}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#161922] text-xs cursor-pointer"
                      >
                        <div className="font-medium text-slate-900 dark:text-white">Temporary (this chat only)</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          PDF, DOCX, TXT · up to 20 MB · 24h retention
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerFilePicker('permanent')}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#161922] text-xs cursor-pointer"
                      >
                        <div className="font-medium text-slate-900 dark:text-white">Save to Knowledge Base</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Up to 20 MB · persists across conversations
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Web Search Mode Segmented Control */}
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 text-xs">
                <span className="inline-flex items-center gap-1 pl-2 pr-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Globe className="w-3 h-3" />
                  <span>Web:</span>
                </span>
                {(['auto', 'on', 'off'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeWebSearchMode(mode)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                      webSearchMode === mode
                        ? 'bg-white dark:bg-[#232736] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {/* Gmail Read-Only Tool Toggle / Quick Connect */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (isGmailConnected) {
                      onToggleGmailTool();
                    } else {
                      setGmailPopoverOpen((v) => !v);
                    }
                  }}
                  title={
                    isGmailConnected
                      ? `Connected: ${activeGmailEmail} (${gmailToolEnabled ? 'Forced On' : 'Auto when asked'})`
                      : 'Connect Gmail (Google OAuth Read-Only)'
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isGmailConnected && gmailToolEnabled
                      ? 'bg-[#5252E8]/10 text-[#5252E8] dark:text-indigo-300 border border-[#5252E8]/30'
                      : isGmailConnected
                        ? 'text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-[#161922]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#161922]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {isGmailConnected
                      ? gmailToolEnabled
                        ? 'Gmail: On'
                        : 'Gmail'
                      : 'Gmail'}
                  </span>
                </button>

                {gmailPopoverOpen && !isGmailConnected && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setGmailPopoverOpen(false)} />
                    <div className="absolute bottom-full left-0 mb-2 w-80 z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] shadow-xl p-3.5 space-y-2.5 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Connect Gmail (Google OAuth Read-Only)
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Grants minimum read-only permission (<code className="font-mono">gmail.readonly</code>) separately from Google Sign-In.
                        </p>
                      </div>

                      {!gmailLiveAllowed && (
                        <div className="p-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/20 text-[11px] text-amber-800 dark:text-amber-200">
                          Public Gmail OAuth is disabled until Google verification completes (feature flag).
                        </div>
                      )}

                      <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quickGmailConsent}
                          onChange={(e) => setQuickGmailConsent(e.target.checked)}
                          className="mt-0.5 accent-[#5252E8]"
                        />
                        <span>Allow read-only email excerpts to be used with my selected model.</span>
                      </label>

                      {(quickGmailErr || gmailError) && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">
                          {quickGmailErr || gmailError}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setGmailPopoverOpen(false);
                            onNavigateToApps();
                          }}
                          className="text-[11px] text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                        >
                          Connected Apps →
                        </button>
                        <button
                          type="button"
                          disabled={quickGmailBusy || gmailConnecting || !gmailLiveAllowed}
                          onClick={() => void handleQuickGmailConnect()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-45 text-white text-xs font-medium cursor-pointer"
                        >
                          {(quickGmailBusy || gmailConnecting) && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>{quickGmailBusy || gmailConnecting ? 'Authorizing...' : 'Authorize OAuth'}</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Send / Stop Generation */}
            {isStreaming ? (
              <button
                type="button"
                onClick={onStopGeneration}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-40 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Send</span>
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {webSearchMode !== 'off' && configStatus && !tavilyReady && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-amber-600 dark:text-amber-400 px-1">
              <span>
                Connect a Tavily API key so Web: Auto can automatically search recent news and live facts.
              </span>
              <button
                type="button"
                onClick={onNavigateToApps}
                className="font-medium underline shrink-0 cursor-pointer"
              >
                Connect Tavily →
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
