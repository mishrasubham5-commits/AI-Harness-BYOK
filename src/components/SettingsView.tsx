import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Menu,
  Moon,
  ShieldCheck,
  Sliders,
  Sun,
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type {
  KeyStatus,
  ModelOption,
  ProviderId,
  ServerConfigStatus,
  UserPreferences,
  VaultKeyId,
} from '../types/workspace';

interface SettingsViewProps {
  isDemoMode?: boolean;
  onExitDemo?: () => void;
  keyStatuses: Record<VaultKeyId, KeyStatus>;
  configStatus: ServerConfigStatus | null;
  preferences: UserPreferences;
  defaultProvider: ProviderId;
  defaultModel: string;
  modelsByProvider: Record<ProviderId, ModelOption[]>;
  onSaveKey: (provider: VaultKeyId, apiKey: string) => Promise<void>;
  onValidateKey: (provider: VaultKeyId) => Promise<void>;
  onRemoveKey: (provider: VaultKeyId) => Promise<void>;
  onSavePreferences: (
    updates: Partial<UserPreferences>,
    nextDefaults?: { defaultProvider: ProviderId; defaultModel: string }
  ) => Promise<void>;
  onOpenMobileSidebar: () => void;
}

export function SettingsView({
  isDemoMode = false,
  onExitDemo,
  keyStatuses,
  configStatus,
  preferences,
  defaultProvider,
  defaultModel,
  modelsByProvider,
  onSaveKey,
  onValidateKey,
  onRemoveKey,
  onSavePreferences,
  onOpenMobileSidebar,
}: SettingsViewProps) {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<'keys' | 'instructions'>('keys');

  // Key inputs (never pre-populated with decrypted keys)
  const [openaiInput, setOpenaiInput] = useState('');
  const [geminiInput, setGeminiInput] = useState('');
  const [anthropicInput, setAnthropicInput] = useState('');
  const [tavilyInput, setTavilyInput] = useState('');
  const [busyProvider, setBusyProvider] = useState<VaultKeyId | null>(null);
  const [providerMsg, setProviderMsg] = useState<
    Record<VaultKeyId, { type: 'success' | 'error'; text: string } | null>
  >({
    openai: null,
    gemini: null,
    anthropic: null,
    tavily: null,
  });

  // Custom instructions & defaults
  const [aiRole, setAiRole] = useState(preferences.aiRole);
  const [aboutYou, setAboutYou] = useState(preferences.aboutYou);
  const [communicationStyle, setCommunicationStyle] = useState(preferences.communicationStyle);
  const [responseFormat, setResponseFormat] = useState(preferences.responseFormat);
  const [additionalInstructions, setAdditionalInstructions] = useState(preferences.additionalInstructions);
  const [selProvider, setSelProvider] = useState<ProviderId>(defaultProvider);
  const [selModel, setSelModel] = useState(defaultModel);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSavedBanner, setPrefsSavedBanner] = useState(false);

  useEffect(() => {
    setAiRole(preferences.aiRole);
    setAboutYou(preferences.aboutYou);
    setCommunicationStyle(preferences.communicationStyle);
    setResponseFormat(preferences.responseFormat);
    setAdditionalInstructions(preferences.additionalInstructions);
  }, [preferences]);

  useEffect(() => {
    setSelProvider(defaultProvider);
    setSelModel(defaultModel);
  }, [defaultProvider, defaultModel]);

  const handleSaveProviderKey = async (provider: VaultKeyId) => {
    const raw =
      provider === 'openai'
        ? openaiInput
        : provider === 'gemini'
          ? geminiInput
          : provider === 'anthropic'
            ? anthropicInput
            : tavilyInput;
    const val = raw.trim();
    if (!val) {
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: { type: 'error', text: 'Enter an API key before saving.' },
      }));
      return;
    }

    setBusyProvider(provider);
    setProviderMsg((prev) => ({ ...prev, [provider]: null }));
    try {
      await onSaveKey(provider, val);
      if (provider === 'openai') setOpenaiInput('');
      else if (provider === 'gemini') setGeminiInput('');
      else if (provider === 'anthropic') setAnthropicInput('');
      else setTavilyInput('');
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: { type: 'success', text: 'API key validated and encrypted on the server.' },
      }));
    } catch (err) {
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: {
          type: 'error',
          text: err instanceof Error ? err.message : 'Validation failed.',
        },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleValidateExisting = async (provider: VaultKeyId) => {
    setBusyProvider(provider);
    setProviderMsg((prev) => ({ ...prev, [provider]: null }));
    try {
      await onValidateKey(provider);
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: { type: 'success', text: 'Stored key is valid and active.' },
      }));
    } catch (err) {
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: {
          type: 'error',
          text: err instanceof Error ? err.message : 'Validation failed.',
        },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleRemoveExisting = async (provider: VaultKeyId) => {
    setBusyProvider(provider);
    setProviderMsg((prev) => ({ ...prev, [provider]: null }));
    try {
      await onRemoveKey(provider);
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: { type: 'success', text: 'Credential removed from vault.' },
      }));
    } catch (err) {
      setProviderMsg((prev) => ({
        ...prev,
        [provider]: {
          type: 'error',
          text: err instanceof Error ? err.message : 'Removal failed.',
        },
      }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSaveInstructions = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefsSavedBanner(false);
    try {
      await onSavePreferences(
        {
          aiRole: aiRole.slice(0, 1000),
          aboutYou: aboutYou.slice(0, 4000),
          communicationStyle: communicationStyle.slice(0, 2000),
          responseFormat: responseFormat.slice(0, 2000),
          additionalInstructions: additionalInstructions.slice(0, 4000),
        },
        { defaultProvider: selProvider, defaultModel: selModel }
      );
      setPrefsSavedBanner(true);
      setTimeout(() => setPrefsSavedBanner(false), 3000);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleResetInstructions = () => {
    setAiRole('');
    setAboutYou('');
    setCommunicationStyle('');
    setResponseFormat('');
    setAdditionalInstructions('');
  };

  const providerCards: Array<{
    id: VaultKeyId;
    badge: string;
    title: string;
    subtitle: string;
    placeholder: string;
    docsUrl: string;
    docsLabel: string;
    inputVal: string;
    setInputVal: (v: string) => void;
  }> = [
    {
      id: 'openai',
      badge: 'OA',
      title: 'OpenAI',
      subtitle: 'GPT-4o, GPT-4.1, o3-mini',
      placeholder: 'sk-...',
      docsUrl: 'https://platform.openai.com/api-keys',
      docsLabel: 'Get an OpenAI API key',
      inputVal: openaiInput,
      setInputVal: setOpenaiInput,
    },
    {
      id: 'gemini',
      badge: 'GM',
      title: 'Google Gemini',
      subtitle: 'Gemini 4 Hydrogen, Neon, Carbon & Flash Lite',
      placeholder: 'AIza...',
      docsUrl: 'https://aistudio.google.com/apikey',
      docsLabel: 'Get a Gemini API key',
      inputVal: geminiInput,
      setInputVal: setGeminiInput,
    },
    {
      id: 'anthropic',
      badge: 'AC',
      title: 'Anthropic Claude',
      subtitle: 'Claude Sonnet 4, 3.7 Sonnet, 3.5 Haiku',
      placeholder: 'sk-ant-...',
      docsUrl: 'https://console.anthropic.com/settings/keys',
      docsLabel: 'Get an Anthropic API key',
      inputVal: anthropicInput,
      setInputVal: setAnthropicInput,
    },
    {
      id: 'tavily',
      badge: 'TV',
      title: 'Tavily Web Search',
      subtitle: 'Automatic live web & recent news search',
      placeholder: 'tvly-...',
      docsUrl: 'https://app.tavily.com',
      docsLabel: 'Get a Tavily API key',
      inputVal: tavilyInput,
      setInputVal: setTavilyInput,
    },
  ];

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
            Settings & API Keys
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
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Sub-navigation Tabs */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#161922] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('keys')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'keys'
                  ? 'bg-white dark:bg-[#232736] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>API Key Management</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('instructions')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'instructions'
                  ? 'bg-white dark:bg-[#232736] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Custom Instructions & Defaults</span>
            </button>
          </div>

          {isDemoMode && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/20 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-indigo-200">
              <span>
                <strong>Explore Demo Mode:</strong> Sample credentials are simulated locally. Sign in with Google to encrypt and store your own live API keys.
              </span>
              {onExitDemo && (
                <button
                  type="button"
                  onClick={onExitDemo}
                  className="px-3 py-1.5 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] text-white font-medium cursor-pointer"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          )}

          {activeTab === 'keys' && (
            <div className="space-y-6">
              {/* Security Assurance Banner */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    You retain full control of your API credentials
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Saved keys are encrypted at rest on the server using AES-256-GCM and never returned to the browser in plaintext. Usage is billed directly by your provider—AI Harness adds zero markup and never falls back to another key.
                  </p>
                  {!isDemoMode && configStatus && !configStatus.envEncryptionSecretConfigured && (
                    <p className="text-slate-500 dark:text-slate-400 pt-1">
                      Vault uses the persistent server master key on disk. For multi-instance Cloud Run scaling, also configure{' '}
                      <code className="font-mono">BYOK_ENCRYPTION_SECRET</code> in environment secrets.
                    </p>
                  )}
                </div>
              </div>

              {/* Provider & Tool Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {providerCards.map((card) => {
                  const status = keyStatuses[card.id];
                  const isConnected = status.status === 'connected';
                  const isInvalid = status.status === 'invalid';
                  const isBusy = busyProvider === card.id;
                  const feedback = providerMsg[card.id];

                  return (
                    <div
                      key={card.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#161922] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                              {card.badge}
                            </div>
                            <div className="min-w-0">
                              <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {card.title}
                              </h2>
                              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                                {card.subtitle}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                              isConnected
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isInvalid
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isConnected ? 'Connected' : isInvalid ? 'Invalid Key' : 'Disconnected'}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <label className="font-medium text-slate-700 dark:text-slate-300">
                              API Key
                            </label>
                            {status.keyHint && (
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                Stored: {status.keyHint}
                              </span>
                            )}
                          </div>
                          <input
                            type="password"
                            autoComplete="off"
                            value={card.inputVal}
                            onChange={(e) => card.setInputVal(e.target.value)}
                            placeholder={
                              status.status !== 'disconnected'
                                ? 'Enter new key to replace stored credential...'
                                : card.placeholder
                            }
                            className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#5252E8]"
                          />
                        </div>

                        {(feedback || status.errorMessage) && (
                          <div
                            className={`flex items-start gap-2 text-xs p-2.5 rounded-lg border ${
                              feedback?.type === 'success'
                                ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300'
                                : 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {feedback?.type === 'success' ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            )}
                            <span>{feedback?.text || status.errorMessage}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <a
                            href={card.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#5252E8] dark:text-indigo-400 hover:underline"
                          >
                            <span>{card.docsLabel}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {status.updatedAt && (
                            <span className="tabular-nums">
                              Updated {new Date(status.updatedAt).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        <button
                          type="button"
                          disabled={isBusy || isDemoMode}
                          onClick={() => void handleSaveProviderKey(card.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{status.status !== 'disconnected' ? 'Update Key' : 'Save Key'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isDemoMode || status.status === 'disconnected'}
                          onClick={() => void handleValidateExisting(card.id)}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#161922] disabled:opacity-40 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Validate
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isDemoMode || status.status === 'disconnected'}
                          onClick={() => void handleRemoveExisting(card.id)}
                          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 text-xs font-medium text-slate-600 dark:text-slate-400 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'instructions' && (
            <form
              onSubmit={handleSaveInstructions}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111318] p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Global Custom Instructions & Default Model
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Applies to OpenAI, Google Gemini, and Anthropic Claude across all subsequent conversations.
                  </p>
                </div>
                {prefsSavedBanner && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Changes saved</span>
                  </span>
                )}
              </div>

              {/* Default Model Preference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Provider
                  </label>
                  <select
                    value={selProvider}
                    onChange={(e) => {
                      const nextProv = e.target.value as ProviderId;
                      setSelProvider(nextProv);
                      const first = modelsByProvider[nextProv]?.[0]?.id;
                      if (first) setSelModel(first);
                    }}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic Claude</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Model
                  </label>
                  <select
                    value={selModel}
                    onChange={(e) => setSelModel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                  >
                    {(modelsByProvider[selProvider] || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.id})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  AI Role
                </label>
                <input
                  type="text"
                  maxLength={1000}
                  value={aiRole}
                  onChange={(e) => setAiRole(e.target.value)}
                  placeholder="e.g., Principal systems architect and TypeScript reviewer"
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  About You (Professional Context)
                </label>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={aboutYou}
                  onChange={(e) => setAboutYou(e.target.value)}
                  placeholder="Role, domain, and background context shared across new conversations..."
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Preferred Communication Style
                  </label>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={communicationStyle}
                    onChange={(e) => setCommunicationStyle(e.target.value)}
                    placeholder="Direct, analytical, and free of filler. Lead with the recommendation..."
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Preferred Answer Format
                  </label>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={responseFormat}
                    onChange={(e) => setResponseFormat(e.target.value)}
                    placeholder="Use markdown tables for comparisons, fenced TypeScript blocks for code..."
                    className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Additional Behavioral Instructions
                </label>
                <textarea
                  rows={2}
                  maxLength={4000}
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value)}
                  placeholder="Any extra rules or formatting constraints..."
                  className="w-full px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0B0C10] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#5252E8]"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleResetInstructions}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#161922] text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  Reset Instructions
                </button>
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5252E8] hover:bg-[#4444d6] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  {savingPrefs && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
