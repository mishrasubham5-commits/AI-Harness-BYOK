import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ChatView } from './components/ChatView';
import { ConnectedAppsView } from './components/ConnectedAppsView';
import { DailyBriefView } from './components/DailyBriefView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { OnboardingView } from './components/OnboardingView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { useAuth } from './contexts/AuthContext';
import { useTheme } from './contexts/ThemeContext';
import {
  cleanupTempDocumentsApi,
  connectGmailOAuthSession,
  deleteDocumentVectorsApi,
  deleteStoredApiKey,
  disconnectGmailOAuth,
  fetchAvailableModels,
  fetchBriefScheduleConfig,
  fetchConfigStatus,
  fetchDailyBriefs,
  fetchGmailStatus,
  fetchKeyStatuses,
  generateDailyBriefApi,
  hydrateCredentialsApi,
  hydrateDocumentChunksApi,
  saveApiKey,
  streamChatCompletion,
  updateBriefScheduleConfig,
  uploadDocumentForRag,
  validateStoredApiKey,
} from './lib/api';
import {
  DEMO_BRIEF_SCHEDULE,
  DEMO_CONFIG_STATUS,
  DEMO_CONVERSATIONS,
  DEMO_DAILY_BRIEFS,
  DEMO_DOCUMENTS,
  DEMO_GMAIL_STATUS,
  DEMO_KEY_STATUSES,
  DEMO_MESSAGES_BY_CONV,
  DEMO_PREFERENCES,
  DEMO_PROFILE,
  DEMO_UID,
  generateDemoChatReply,
} from './lib/demoData';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import type {
  BriefScheduleConfig,
  ChatMessage,
  CitationItem,
  Conversation,
  DailyBriefReport,
  DocumentChunkRecord,
  DocumentRecord,
  EncryptedEnvelope,
  GmailConnectionStatus,
  KeyStatus,
  MessageAttachment,
  ModelOption,
  ProviderId,
  ServerConfigStatus,
  UsageLogRecord,
  UserPreferences,
  VaultKeyId,
  WebSearchMode,
  WorkspaceView,
} from './types/workspace';

function generateId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '');
  return `${prefix}_${rand}`;
}

function sortMillis(ts: unknown): number {
  if (!ts) return Date.now();
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  return 0;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  ownerId: '',
  aboutYou: '',
  communicationStyle: '',
  responseFormat: '',
  aiRole: '',
  additionalInstructions: '',
};

const EMPTY_KEY_STATUSES: Record<VaultKeyId, KeyStatus> = {
  openai: { provider: 'openai', status: 'disconnected', keyHint: '', errorMessage: '', updatedAt: '' },
  gemini: { provider: 'gemini', status: 'disconnected', keyHint: '', errorMessage: '', updatedAt: '' },
  anthropic: { provider: 'anthropic', status: 'disconnected', keyHint: '', errorMessage: '', updatedAt: '' },
  tavily: { provider: 'tavily', status: 'disconnected', keyHint: '', errorMessage: '', updatedAt: '' },
};

const EMPTY_GMAIL_OAUTH_STATUS: GmailConnectionStatus = {
  connected: false,
  email: '',
  authMethod: 'none',
  hasOfflineRefresh: false,
  scopes: [],
  errorMessage: '',
  updatedAt: '',
};

const DEFAULT_BRIEF_SCHEDULE: BriefScheduleConfig = {
  enabled: false,
  timeHHMM: '07:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  recurringConsent: false,
  consentAtIso: '',
  defaultProvider: 'gemini',
  defaultModel: 'gemini-4-hydrogen',
  lastRunDate: '',
  lastStatus: 'idle',
  lastError: '',
};

const FALLBACK_MODELS: Record<ProviderId, ModelOption[]> = {
  gemini: [
    {
      id: 'gemini-4-hydrogen',
      name: 'Gemini 4 Hydrogen',
      provider: 'gemini',
      description: 'Fast, balanced model for everyday chat, tools, and synthesis',
      supportsTools: true,
    },
    {
      id: 'gemini-4-neon',
      name: 'Gemini 4 Neon',
      provider: 'gemini',
      description: 'High-intelligence reasoning for coding and complex workflows',
      supportsTools: true,
    },
    {
      id: 'gemini-4-carbon',
      name: 'Gemini 4 Carbon',
      provider: 'gemini',
      description: 'Maximum reasoning depth for architecture and research',
      supportsTools: true,
    },
    {
      id: 'gemini-3.1-flash-lite',
      name: 'Gemini 3.1 Flash Lite',
      provider: 'gemini',
      description: 'Ultra-low latency lightweight model',
      supportsTools: true,
    },
  ],
  openai: [
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      provider: 'openai',
      description: 'Flagship multimodal OpenAI model',
      supportsTools: true,
    },
    {
      id: 'gpt-4o-mini',
      name: 'GPT-4o Mini',
      provider: 'openai',
      description: 'Fast, cost-efficient OpenAI model',
      supportsTools: true,
    },
    {
      id: 'o3-mini',
      name: 'o3-mini',
      provider: 'openai',
      description: 'Compact reasoning model for STEM and logic',
      supportsTools: true,
    },
  ],
  anthropic: [
    {
      id: 'claude-sonnet-4-20250514',
      name: 'Claude Sonnet 4',
      provider: 'anthropic',
      description: 'Balanced Anthropic flagship model for coding, analysis, and tool use',
      supportsTools: true,
    },
    {
      id: 'claude-3-7-sonnet-20250219',
      name: 'Claude 3.7 Sonnet',
      provider: 'anthropic',
      description: 'High-capability reasoning and synthesis model',
      supportsTools: true,
    },
    {
      id: 'claude-3-5-haiku-20241022',
      name: 'Claude 3.5 Haiku',
      provider: 'anthropic',
      description: 'Fast, cost-efficient Claude model',
      supportsTools: true,
    },
  ],
};

export default function App() {
  const {
    user,
    profile,
    authReady,
    isDemoMode,
    exitDemoMode,
    gmailAccessToken,
    gmailConnectedEmail,
    gmailConnecting,
    gmailError,
    connectGmail,
    updateUserDefaults,
  } = useAuth();
  const { theme } = useTheme();

  const [activeView, setActiveView] = useState<WorkspaceView>('chat');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Server config, keys, models, Gmail OAuth
  const [configStatus, setConfigStatus] = useState<ServerConfigStatus | null>(null);
  const [keyStatuses, setKeyStatuses] = useState<Record<VaultKeyId, KeyStatus>>(EMPTY_KEY_STATUSES);
  const [gmailOAuthStatus, setGmailOAuthStatus] = useState<GmailConnectionStatus>(EMPTY_GMAIL_OAUTH_STATUS);
  const [modelsByProvider, setModelsByProvider] = useState<Record<ProviderId, ModelOption[]>>(FALLBACK_MODELS);

  // Daily Brief reports & schedule
  const [dailyBriefs, setDailyBriefs] = useState<DailyBriefReport[]>([]);
  const [briefSchedule, setBriefSchedule] = useState<BriefScheduleConfig>(DEFAULT_BRIEF_SCHEDULE);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [briefError, setBriefError] = useState('');

  // Conversations & messages (Firestore when authenticated; local state in Demo Mode)
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [demoMessagesByConv, setDemoMessagesByConv] = useState<Record<string, ChatMessage[]>>(
    DEMO_MESSAGES_BY_CONV
  );

  // Active model & composer state
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [model, setModel] = useState<string>('gemini-4-hydrogen');
  const [webSearchMode, setWebSearchMode] = useState<WebSearchMode>('auto');
  const [gmailToolEnabled, setGmailToolEnabled] = useState(false);

  // Personalization (Custom Instructions only — Personal Memory removed)
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);

  // Documents / RAG
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docUploadError, setDocUploadError] = useState('');

  // Streaming state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingStatus, setStreamingStatus] = useState('');
  const [streamingTools, setStreamingTools] = useState<string[]>([]);
  const [streamingCitations, setStreamingCitations] = useState<CitationItem[]>([]);
  const [chatError, setChatError] = useState('');
  const streamAbortRef = useRef<AbortController | null>(null);
  const demoTimeoutRef = useRef<number | null>(null);

  // Reset / Seed Demo Workspace cleanly when toggling Demo Mode
  useEffect(() => {
    if (isDemoMode) {
      setConfigStatus(DEMO_CONFIG_STATUS);
      setKeyStatuses(DEMO_KEY_STATUSES);
      setGmailOAuthStatus(DEMO_GMAIL_STATUS);
      setModelsByProvider(FALLBACK_MODELS);
      setDailyBriefs(DEMO_DAILY_BRIEFS);
      setBriefSchedule(DEMO_BRIEF_SCHEDULE);
      setBriefError('');
      setConversations(DEMO_CONVERSATIONS);
      setDemoMessagesByConv(DEMO_MESSAGES_BY_CONV);
      setActiveConversationId(DEMO_CONVERSATIONS[0].id);
      setMessages(DEMO_MESSAGES_BY_CONV[DEMO_CONVERSATIONS[0].id] || []);
      setDocuments(DEMO_DOCUMENTS);
      setPreferences(DEMO_PREFERENCES);
      setProvider(DEMO_PROFILE.defaultProvider);
      setModel(DEMO_PROFILE.defaultModel);
      setChatError('');
      setDocUploadError('');
      setActiveView('chat');
      return;
    }

    if (!user?.uid) {
      setConfigStatus(null);
      setKeyStatuses(EMPTY_KEY_STATUSES);
      setGmailOAuthStatus(EMPTY_GMAIL_OAUTH_STATUS);
      setDailyBriefs([]);
      setBriefSchedule(DEFAULT_BRIEF_SCHEDULE);
      setBriefError('');
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      setDocuments([]);
      setPreferences(DEFAULT_PREFERENCES);
    }
  }, [isDemoMode, user?.uid]);

  // Sync user's saved theme preference to Firestore when toggled
  const prevThemeRef = useRef(theme);
  useEffect(() => {
    if (!isDemoMode && prevThemeRef.current !== theme && user && profile && profile.theme !== theme) {
      prevThemeRef.current = theme;
      void updateUserDefaults({ theme });
    } else {
      prevThemeRef.current = theme;
    }
  }, [theme, user, profile, isDemoMode, updateUserDefaults]);

  // Apply profile defaults on sign-in
  useEffect(() => {
    if (!isDemoMode && profile && !activeConversationId) {
      setProvider(profile.defaultProvider || 'gemini');
      setModel(profile.defaultModel || 'gemini-4-hydrogen');
    }
  }, [profile, activeConversationId, isDemoMode]);

  const syncEncryptedCredentialToFirestore = useCallback(
    async (uid: string, envelope: EncryptedEnvelope) => {
      const path = `users/${uid}/credentials/${envelope.provider}`;
      try {
        await setDoc(doc(db, 'users', uid, 'credentials', envelope.provider), {
          ownerId: uid,
          provider: envelope.provider,
          status: envelope.status,
          keyHint: envelope.keyHint.slice(0, 320),
          errorMessage: envelope.errorMessage.slice(0, 300),
          iv: envelope.iv.slice(0, 128),
          authTag: envelope.authTag.slice(0, 128),
          ciphertext: envelope.ciphertext.slice(0, 4096),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    []
  );

  const deleteEncryptedCredentialFromFirestore = useCallback(
    async (
      uid: string,
      slot: 'openai' | 'gemini' | 'anthropic' | 'tavily' | 'gmail_oauth' | 'gmail_imap'
    ) => {
      const path = `users/${uid}/credentials/${slot}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'credentials', slot));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    []
  );

  const syncConnectedAppToFirestore = useCallback(
    async (
      uid: string,
      appId: 'gmail' | 'tavily',
      payload: {
        connected: boolean;
        accountLabel: string;
        authMethod: 'oauth' | 'api_key' | 'none';
        permissionsScope: string;
      }
    ) => {
      const path = `users/${uid}/connectedApps/${appId}`;
      try {
        await setDoc(doc(db, 'users', uid, 'connectedApps', appId), {
          ownerId: uid,
          appId,
          connected: payload.connected,
          accountLabel: payload.accountLabel.slice(0, 320),
          authMethod: payload.authMethod,
          permissionsScope: payload.permissionsScope.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    []
  );

  const writeUsageLog = useCallback(
    async (uid: string, entry: Omit<UsageLogRecord, 'id' | 'ownerId' | 'createdAt'>) => {
      const logId = generateId('log');
      const path = `users/${uid}/usageLogs/${logId}`;
      try {
        await setDoc(doc(db, 'users', uid, 'usageLogs', logId), {
          ownerId: uid,
          action: entry.action,
          provider: entry.provider,
          model: entry.model.slice(0, 100),
          status: entry.status,
          tokenCount: Math.max(0, Math.round(entry.tokenCount)),
          inputTokens:
            typeof entry.inputTokens === 'number' ? Math.max(0, Math.round(entry.inputTokens)) : null,
          outputTokens:
            typeof entry.outputTokens === 'number' ? Math.max(0, Math.round(entry.outputTokens)) : null,
          totalTokens:
            typeof entry.totalTokens === 'number' ? Math.max(0, Math.round(entry.totalTokens)) : null,
          tokenSource: entry.tokenSource ?? (entry.tokenCount > 0 ? 'reported' : 'unavailable'),
          estimatedCostUsd:
            typeof entry.estimatedCostUsd === 'number' ? Math.max(0, entry.estimatedCostUsd) : null,
          estimatedCostInr:
            typeof entry.estimatedCostInr === 'number' ? Math.max(0, entry.estimatedCostInr) : null,
          costAvailable: Boolean(entry.costAvailable),
          toolCallCount: Math.max(0, Math.round(entry.toolCallCount ?? entry.toolsUsed.length)),
          executedAtIso: (entry.executedAtIso || new Date().toISOString()).slice(0, 64),
          latencyMs: Math.max(0, Math.round(entry.latencyMs)),
          toolsUsed: entry.toolsUsed.slice(0, 10),
          errorMessage: entry.errorMessage.slice(0, 500),
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit logging
        console.warn(`Usage log skipped for ${path}`);
      }
    },
    []
  );

  const persistBriefToFirestoreOnce = useCallback(async (uid: string, brief: DailyBriefReport) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(brief.briefDate)) return;
    const briefRef = doc(db, 'users', uid, 'dailyBriefs', brief.briefDate);
    try {
      const existingSnap = await getDoc(briefRef);
      if (existingSnap.exists()) return;
      await setDoc(briefRef, {
        ownerId: uid,
        briefDate: brief.briefDate,
        timezone: (brief.timezone || 'UTC').slice(0, 80),
        title: (brief.title || `Daily Brief — ${brief.briefDate}`).slice(0, 200),
        status: brief.status,
        kpis: {
          totalEmails: Math.max(0, Math.round(brief.kpis?.totalEmails || 0)),
          importantEmails: Math.max(0, Math.round(brief.kpis?.importantEmails || 0)),
          requiredActions: Math.max(0, Math.round(brief.kpis?.requiredActions || 0)),
          detectedPayments: Math.max(0, Math.round(brief.kpis?.detectedPayments || 0)),
        },
        executiveSummary: (brief.executiveSummary || '').slice(0, 4000),
        importantEmails: (brief.importantEmails || []).slice(0, 35),
        financialUpdates: brief.financialUpdates,
        careerOpportunities: (brief.careerOpportunities || []).slice(0, 25),
        upcomingEvents: (brief.upcomingEvents || []).slice(0, 25),
        categories: (brief.categories || []).slice(0, 20),
        skippedEmails: (brief.skippedEmails || []).slice(0, 50),
        skippedCount: Math.max(0, Math.round(brief.skippedCount || 0)),
        emailsAnalysed: Math.max(0, Math.round(brief.emailsAnalysed || 0)),
        provider: brief.provider,
        model: (brief.model || 'system').slice(0, 100),
        executedAtIso: (brief.executedAtIso || new Date().toISOString()).slice(0, 64),
        latencyMs: Math.max(0, Math.round(brief.latencyMs || 0)),
        inputTokens: typeof brief.inputTokens === 'number' ? Math.max(0, Math.round(brief.inputTokens)) : null,
        outputTokens:
          typeof brief.outputTokens === 'number' ? Math.max(0, Math.round(brief.outputTokens)) : null,
        totalTokens: typeof brief.totalTokens === 'number' ? Math.max(0, Math.round(brief.totalTokens)) : null,
        tokenCount: Math.max(0, Math.round(brief.tokenCount || 0)),
        tokenSource: brief.tokenSource === 'reported' ? 'reported' : 'unavailable',
        estimatedCostUsd:
          typeof brief.estimatedCostUsd === 'number' ? Math.max(0, brief.estimatedCostUsd) : null,
        estimatedCostInr:
          typeof brief.estimatedCostInr === 'number' ? Math.max(0, brief.estimatedCostInr) : null,
        costAvailable: Boolean(brief.costAvailable),
        summaryMarkdown: (brief.summaryMarkdown || '').slice(0, 40000),
        topics: (brief.topics || []).slice(0, 20).map((t) => String(t).slice(0, 80)),
        sourceCount: Math.max(0, Math.round(brief.sourceCount || 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if Firestore rule rejects duplicate or offline cache conflict
    }
  }, []);

  const persistScheduleToFirestore = useCallback(async (uid: string, sched: BriefScheduleConfig) => {
    const path = `users/${uid}/briefSchedules/default`;
    try {
      const normalizedConsent = Boolean(sched.recurringConsent);
      await setDoc(doc(db, 'users', uid, 'briefSchedules', 'default'), {
        ownerId: uid,
        enabled: Boolean(sched.enabled && normalizedConsent),
        timeHHMM: /^([01]\d|2[0-3]):[0-5]\d$/.test(sched.timeHHMM) ? sched.timeHHMM : '07:00',
        timezone: (sched.timezone || 'UTC').slice(0, 80),
        recurringConsent: normalizedConsent,
        consentAtIso: (sched.consentAtIso || '').slice(0, 64),
        defaultProvider: sched.defaultProvider || 'gemini',
        defaultModel: (sched.defaultModel || 'gemini-4-hydrogen').slice(0, 100),
        lastRunDate: (sched.lastRunDate || '').slice(0, 32),
        lastStatus: sched.lastStatus || 'idle',
        lastError: (sched.lastError || '').slice(0, 400),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, []);

  // Sync in-memory Gmail OAuth state to connectedApps when user grants/revokes OAuth
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) return;
    if (gmailOAuthStatus.connected) return;
    void syncConnectedAppToFirestore(user.uid, 'gmail', {
      connected: Boolean(gmailAccessToken),
      accountLabel: gmailConnectedEmail || '',
      authMethod: gmailAccessToken ? 'oauth' : 'none',
      permissionsScope: gmailAccessToken ? 'https://www.googleapis.com/auth/gmail.readonly' : '',
    });
  }, [
    isDemoMode,
    authReady,
    user?.uid,
    gmailAccessToken,
    gmailConnectedEmail,
    gmailOAuthStatus.connected,
    syncConnectedAppToFirestore,
  ]);

  // Authenticated bootstrap: hydrate server vault & document chunks from Firestore, load config/keys/models/briefs,
  // and safely purge obsolete legacy Personal Memory / providerStatus / gmail_imap records.
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) return;
    const uid = user.uid;
    let cancelled = false;

    const bootstrapBackend = async () => {
      try {
        // 1. Restore encrypted credential envelopes stored in Firestore (and purge legacy gmail_imap slot)
        const credSnap = await getDocs(
          query(collection(db, 'users', uid, 'credentials'), where('ownerId', '==', uid), limit(10))
        );
        const envelopes: EncryptedEnvelope[] = [];
        for (const d of credSnap.docs) {
          const rawData = d.data() as Record<string, unknown>;
          const rawProvider = typeof rawData.provider === 'string' ? rawData.provider : '';
          if (d.id === 'gmail_imap' || rawProvider === 'gmail_imap') {
            void deleteDoc(d.ref).catch(() => {});
            continue;
          }
          const data = rawData as Partial<EncryptedEnvelope>;
          if (data.provider && data.iv && data.authTag && data.ciphertext) {
            envelopes.push({
              provider: data.provider as EncryptedEnvelope['provider'],
              iv: data.iv,
              authTag: data.authTag,
              ciphertext: data.ciphertext,
              keyHint: data.keyHint || '',
              status: data.status || 'connected',
              errorMessage: data.errorMessage || '',
              updatedAt: new Date().toISOString(),
            });
          }
        }

        if (envelopes.length > 0) {
          await hydrateCredentialsApi(envelopes);
        }

        if (cancelled) return;

        // 2. Load server config, decrypted key statuses, models, Gmail OAuth status, briefs & schedule
        const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const [cfg, statuses, models, gmailStatus, serverBriefs, serverSchedule] = await Promise.all([
          fetchConfigStatus(),
          fetchKeyStatuses(),
          fetchAvailableModels(),
          fetchGmailStatus(),
          fetchDailyBriefs().catch(() => [] as DailyBriefReport[]),
          fetchBriefScheduleConfig(browserTz).catch(() => DEFAULT_BRIEF_SCHEDULE),
        ]);
        if (cancelled) return;
        setConfigStatus(cfg);
        setKeyStatuses(statuses);
        setModelsByProvider(models);
        setGmailOAuthStatus(gmailStatus);
        void cleanupTempDocumentsApi();

        // Sync any saved Firestore Daily Brief schedule if server copy is unconfigured
        const schedSnap = await getDoc(doc(db, 'users', uid, 'briefSchedules', 'default')).catch(() => null);
        if (schedSnap?.exists()) {
          const fsSched = schedSnap.data() as Partial<BriefScheduleConfig>;
          if (!serverSchedule.updatedAtIso && typeof fsSched.recurringConsent === 'boolean') {
            const restored = await updateBriefScheduleConfig({
              enabled: Boolean(fsSched.enabled && fsSched.recurringConsent),
              timeHHMM: fsSched.timeHHMM || '07:00',
              timezone: fsSched.timezone || browserTz,
              recurringConsent: Boolean(fsSched.recurringConsent),
              defaultProvider: fsSched.defaultProvider || 'gemini',
              defaultModel: fsSched.defaultModel || 'gemini-4-hydrogen',
            }).catch(() => serverSchedule);
            if (!cancelled) setBriefSchedule(restored);
          } else {
            setBriefSchedule(serverSchedule);
          }
        } else {
          setBriefSchedule(serverSchedule);
        }

        // Persist any scheduler-generated briefs into Firestore once
        for (const sb of serverBriefs) {
          void persistBriefToFirestoreOnce(uid, sb);
        }
        setDailyBriefs((prev) => {
          const byDate = new Map<string, DailyBriefReport>();
          for (const b of prev) byDate.set(b.briefDate, b);
          for (const b of serverBriefs) byDate.set(b.briefDate, b);
          return Array.from(byDate.values()).sort((a, b) => b.briefDate.localeCompare(a.briefDate));
        });

        // 3. Rehydrate persisted Knowledge Base chunks from Firestore so RAG works after restarts
        const docsSnap = await getDocs(
          query(collection(db, 'users', uid, 'documents'), where('ownerId', '==', uid), limit(50))
        );
        const chunkPayloads: DocumentChunkRecord[] = [];
        for (const docItem of docsSnap.docs) {
          const docData = docItem.data() as Partial<DocumentRecord>;
          if (docData.status !== 'indexed' && docData.status !== 'completed') continue;
          const chunkSnap = await getDocs(
            query(
              collection(db, 'users', uid, 'documents', docItem.id, 'chunks'),
              where('ownerId', '==', uid),
              limit(200)
            )
          );
          chunkSnap.docs.forEach((c) => {
            const cData = c.data() as Partial<DocumentChunkRecord>;
            if (cData.text && cData.documentId) {
              chunkPayloads.push({
                chunkId: c.id,
                ownerId: uid,
                documentId: cData.documentId,
                documentName: cData.documentName || docData.name || 'Document',
                scope: cData.scope === 'temporary' ? 'temporary' : 'permanent',
                conversationId: cData.conversationId || '',
                pageOrSection: cData.pageOrSection || 'Section 1',
                text: cData.text,
                embedding: Array.isArray(cData.embedding) ? cData.embedding : [],
                embeddingProvider: cData.embeddingProvider || 'lexical',
                createdAt: Date.now(),
              });
            }
          });
        }
        if (chunkPayloads.length > 0 && !cancelled) {
          await hydrateDocumentChunksApi(chunkPayloads);
        }

        // 4. Safely purge obsolete Personal Memory records & legacy providerStatus docs
        const [legacyMemSnap, legacyProvSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid), limit(100))),
          getDocs(query(collection(db, 'users', uid, 'providerStatus'), where('ownerId', '==', uid), limit(20))),
        ]);
        if (legacyMemSnap.docs.length > 0 || legacyProvSnap.docs.length > 0) {
          const batch = writeBatch(db);
          legacyMemSnap.docs.forEach((d) => batch.delete(d.ref));
          legacyProvSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch {
        // Non-fatal during initial workspace hydration
      }
    };

    void bootstrapBackend();
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, authReady, user?.uid, persistBriefToFirestoreOnce]);

  // Firestore listener: Saved Daily Briefs history
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) {
      return;
    }
    const uid = user.uid;
    const briefsPath = `users/${uid}/dailyBriefs`;
    const q = query(collection(db, 'users', uid, 'dailyBriefs'), where('ownerId', '==', uid), limit(30));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fsBriefs = snapshot.docs.map(
          (d) => ({ id: d.id, ...(d.data() as Omit<DailyBriefReport, 'id'>) })
        );
        setDailyBriefs((prev) => {
          const byDate = new Map<string, DailyBriefReport>();
          for (const b of prev) byDate.set(b.briefDate, b);
          for (const b of fsBriefs) byDate.set(b.briefDate, b);
          return Array.from(byDate.values()).sort((a, b) => b.briefDate.localeCompare(a.briefDate));
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, briefsPath);
      }
    );

    return unsubscribe;
  }, [isDemoMode, authReady, user?.uid]);

  // Firestore listener: Conversations
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) {
      return;
    }
    const uid = user.uid;
    const convPath = `users/${uid}/conversations`;
    const q = query(collection(db, 'users', uid, 'conversations'), where('ownerId', '==', uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .sort((a, b) => sortMillis(b.updatedAt || b.createdAt) - sortMillis(a.updatedAt || a.createdAt));
        setConversations(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, convPath);
      }
    );

    return unsubscribe;
  }, [isDemoMode, authReady, user?.uid]);

  // Firestore / Demo messages listener
  useEffect(() => {
    if (isDemoMode) {
      setMessages(activeConversationId ? demoMessagesByConv[activeConversationId] || [] : []);
      return;
    }
    if (!authReady || !user?.uid || !activeConversationId) {
      setMessages([]);
      return;
    }
    const uid = user.uid;
    const msgPath = `users/${uid}/conversations/${activeConversationId}/messages`;
    const q = query(
      collection(db, 'users', uid, 'conversations', activeConversationId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .sort((a, b) => sortMillis(a.createdAt) - sortMillis(b.createdAt));
        setMessages(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, msgPath);
      }
    );

    return unsubscribe;
  }, [isDemoMode, demoMessagesByConv, authReady, user?.uid, activeConversationId]);

  // Firestore listener: Global Preferences (strips obsolete memoryEnabled field if present)
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) {
      return;
    }
    const uid = user.uid;
    const prefPath = `users/${uid}/preferences/global`;
    const unsubscribe = onSnapshot(
      doc(db, 'users', uid, 'preferences', 'global'),
      (snap) => {
        if (snap.exists()) {
          const raw = snap.data() as Record<string, unknown>;
          const cleaned: UserPreferences = {
            ownerId: uid,
            aboutYou: typeof raw.aboutYou === 'string' ? raw.aboutYou : '',
            communicationStyle: typeof raw.communicationStyle === 'string' ? raw.communicationStyle : '',
            responseFormat: typeof raw.responseFormat === 'string' ? raw.responseFormat : '',
            aiRole: typeof raw.aiRole === 'string' ? raw.aiRole : '',
            additionalInstructions:
              typeof raw.additionalInstructions === 'string' ? raw.additionalInstructions : '',
          };
          setPreferences(cleaned);

          if ('memoryEnabled' in raw) {
            void setDoc(doc(db, 'users', uid, 'preferences', 'global'), {
              ...cleaned,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, prefPath);
      }
    );

    return unsubscribe;
  }, [isDemoMode, authReady, user?.uid]);

  // Firestore listener: Documents
  useEffect(() => {
    if (isDemoMode || !authReady || !user?.uid) {
      return;
    }
    const uid = user.uid;
    const docPath = `users/${uid}/documents`;
    const q = query(collection(db, 'users', uid, 'documents'), where('ownerId', '==', uid), limit(100));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<DocumentRecord, 'id'>) }))
          .sort((a, b) => sortMillis(b.createdAt) - sortMillis(a.createdAt));
        setDocuments(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, docPath);
      }
    );

    return unsubscribe;
  }, [isDemoMode, authReady, user?.uid]);

  const activeConversationDocs = useMemo(() => {
    return documents.filter(
      (d) =>
        (d.status === 'indexed' || d.status === 'completed') &&
        (d.scope === 'permanent' || (activeConversationId && d.conversationId === activeConversationId))
    );
  }, [documents, activeConversationId]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  // Handlers: Conversations
  const handleNewChat = () => {
    if (isStreaming) {
      streamAbortRef.current?.abort();
      if (demoTimeoutRef.current) window.clearTimeout(demoTimeoutRef.current);
      setIsStreaming(false);
    }
    setActiveConversationId(null);
    setMessages([]);
    setChatError('');
    setStreamingText('');
    setActiveView('chat');
    if (isDemoMode) {
      setProvider(DEMO_PROFILE.defaultProvider);
      setModel(DEMO_PROFILE.defaultModel);
    } else if (profile) {
      setProvider(profile.defaultProvider || 'gemini');
      setModel(profile.defaultModel || 'gemini-4-hydrogen');
    }
  };

  const handleSelectConversation = (convId: string) => {
    if (isStreaming) {
      streamAbortRef.current?.abort();
      if (demoTimeoutRef.current) window.clearTimeout(demoTimeoutRef.current);
      setIsStreaming(false);
    }
    const conv = conversations.find((c) => c.id === convId);
    if (conv) {
      setProvider(conv.provider);
      setModel(conv.model);
    }
    setActiveConversationId(convId);
    setChatError('');
    setStreamingText('');
    setActiveView('chat');
  };

  const handleRenameConversation = async (convId: string, title: string) => {
    const cleanTitle = title.slice(0, 200);
    if (isDemoMode) {
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: cleanTitle, updatedAt: Date.now() } : c))
      );
      return;
    }
    if (!user?.uid) return;
    const path = `users/${user.uid}/conversations/${convId}`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'conversations', convId), {
        title: cleanTitle,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    if (isDemoMode) {
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      setDemoMessagesByConv((prev) => {
        const next = { ...prev };
        delete next[convId];
        return next;
      });
      setDocuments((prev) => prev.filter((d) => !(d.scope === 'temporary' && d.conversationId === convId)));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
      }
      return;
    }
    if (!user?.uid) return;
    const uid = user.uid;
    try {
      const msgSnap = await getDocs(
        query(collection(db, 'users', uid, 'conversations', convId, 'messages'), where('ownerId', '==', uid), limit(200))
      );
      const tempDocs = documents.filter((d) => d.scope === 'temporary' && d.conversationId === convId);
      const batch = writeBatch(db);
      msgSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'users', uid, 'conversations', convId));
      for (const td of tempDocs) {
        const chunkSnap = await getDocs(
          query(collection(db, 'users', uid, 'documents', td.id, 'chunks'), where('ownerId', '==', uid), limit(200))
        );
        chunkSnap.docs.forEach((c) => batch.delete(c.ref));
        batch.delete(doc(db, 'users', uid, 'documents', td.id));
      }
      await batch.commit();

      await cleanupTempDocumentsApi(convId);

      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/conversations/${convId}`);
    }
  };

  const handleChangeModel = async (nextProvider: ProviderId, nextModel: string) => {
    setProvider(nextProvider);
    setModel(nextModel);
    if (isDemoMode) {
      if (activeConversationId) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversationId ? { ...c, provider: nextProvider, model: nextModel } : c
          )
        );
      }
      return;
    }
    if (user?.uid && activeConversationId) {
      const path = `users/${user.uid}/conversations/${activeConversationId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'conversations', activeConversationId), {
          provider: nextProvider,
          model: nextModel,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  };

  // Handlers: API Keys
  const handleSaveKey = async (prov: VaultKeyId, apiKey: string) => {
    if (isDemoMode || !user?.uid) return;
    const uid = user.uid;
    try {
      const res = await saveApiKey(prov, apiKey);
      setKeyStatuses((prev) => ({ ...prev, [prov]: res.status }));
      if (prov !== 'tavily') {
        setModelsByProvider((prev) => ({ ...prev, [prov]: res.models }));
      } else {
        setConfigStatus((prev) => (prev ? { ...prev, tavilyConfigured: true } : prev));
        await syncConnectedAppToFirestore(uid, 'tavily', {
          connected: true,
          accountLabel: res.status.keyHint,
          authMethod: 'api_key',
          permissionsScope: 'web_search',
        });
      }
      if (res.status.encryptedEnvelope) {
        await syncEncryptedCredentialToFirestore(uid, res.status.encryptedEnvelope);
      }
    } catch (err) {
      const maybeStatus = (err as Error & { status?: KeyStatus }).status;
      if (maybeStatus) {
        setKeyStatuses((prev) => ({ ...prev, [prov]: maybeStatus }));
        if (maybeStatus.encryptedEnvelope) {
          await syncEncryptedCredentialToFirestore(uid, maybeStatus.encryptedEnvelope);
        }
        if (prov === 'tavily') {
          await syncConnectedAppToFirestore(uid, 'tavily', {
            connected: false,
            accountLabel: maybeStatus.keyHint,
            authMethod: 'none',
            permissionsScope: '',
          });
        }
      }
      throw err;
    }
  };

  const handleValidateKey = async (prov: VaultKeyId) => {
    if (isDemoMode || !user?.uid) return;
    const uid = user.uid;
    try {
      const res = await validateStoredApiKey(prov);
      setKeyStatuses((prev) => ({ ...prev, [prov]: res.status }));
      if (prov !== 'tavily') {
        setModelsByProvider((prev) => ({ ...prev, [prov]: res.models }));
      } else {
        await syncConnectedAppToFirestore(uid, 'tavily', {
          connected: true,
          accountLabel: res.status.keyHint,
          authMethod: 'api_key',
          permissionsScope: 'web_search',
        });
      }
      if (res.status.encryptedEnvelope) {
        await syncEncryptedCredentialToFirestore(uid, res.status.encryptedEnvelope);
      }
    } catch (err) {
      const maybeStatus = (err as Error & { status?: KeyStatus }).status;
      if (maybeStatus) {
        setKeyStatuses((prev) => ({ ...prev, [prov]: maybeStatus }));
        if (maybeStatus.encryptedEnvelope) {
          await syncEncryptedCredentialToFirestore(uid, maybeStatus.encryptedEnvelope);
        }
        if (prov === 'tavily') {
          await syncConnectedAppToFirestore(uid, 'tavily', {
            connected: false,
            accountLabel: maybeStatus.keyHint,
            authMethod: 'none',
            permissionsScope: '',
          });
        }
      }
      throw err;
    }
  };

  const handleRemoveKey = async (prov: VaultKeyId) => {
    if (isDemoMode || !user?.uid) return;
    const uid = user.uid;
    const status = await deleteStoredApiKey(prov);
    setKeyStatuses((prev) => ({ ...prev, [prov]: status }));
    await deleteEncryptedCredentialFromFirestore(uid, prov);
    if (prov === 'tavily') {
      void fetchConfigStatus().then(setConfigStatus).catch(() => {});
      await syncConnectedAppToFirestore(uid, 'tavily', {
        connected: false,
        accountLabel: '',
        authMethod: 'none',
        permissionsScope: '',
      });
    }
  };

  // Handlers: Custom Instructions & Preferences
  const handleSavePreferences = async (
    updates: Partial<UserPreferences>,
    nextDefaults?: { defaultProvider: ProviderId; defaultModel: string }
  ) => {
    if (isDemoMode) {
      setPreferences((prev) => ({ ...prev, ...updates }));
      if (nextDefaults) {
        setProvider(nextDefaults.defaultProvider);
        setModel(nextDefaults.defaultModel);
      }
      return;
    }
    if (!user?.uid) return;
    const uid = user.uid;
    const prefPath = `users/${uid}/preferences/global`;
    try {
      await setDoc(doc(db, 'users', uid, 'preferences', 'global'), {
        ownerId: uid,
        aboutYou: updates.aboutYou ?? preferences.aboutYou,
        communicationStyle: updates.communicationStyle ?? preferences.communicationStyle,
        responseFormat: updates.responseFormat ?? preferences.responseFormat,
        aiRole: updates.aiRole ?? preferences.aiRole,
        additionalInstructions: updates.additionalInstructions ?? preferences.additionalInstructions,
        updatedAt: serverTimestamp(),
      });
      if (nextDefaults) {
        await updateUserDefaults(nextDefaults);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, prefPath);
    }
  };

  // Helper: ensure conversation exists before adding attachments or messages
  const ensureConversation = async (initialTitle: string): Promise<string> => {
    if (activeConversationId) return activeConversationId;

    if (isDemoMode) {
      const newConvId = generateId('conv');
      const newConv: Conversation = {
        id: newConvId,
        ownerId: DEMO_UID,
        title: (initialTitle || 'Demo Conversation').slice(0, 200),
        provider,
        model,
        summary: '',
        summaryUpToMessageCount: 0,
        messageCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(newConvId);
      return newConvId;
    }

    if (!user?.uid) throw new Error('Not authenticated.');

    const uid = user.uid;
    const newConvId = generateId('conv');
    const path = `users/${uid}/conversations/${newConvId}`;
    try {
      await setDoc(doc(db, 'users', uid, 'conversations', newConvId), {
        ownerId: uid,
        title: (initialTitle || 'New Conversation').slice(0, 200),
        provider,
        model,
        summary: '',
        summaryUpToMessageCount: 0,
        messageCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveConversationId(newConvId);
      return newConvId;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  // Handlers: Documents / RAG
  const handleUploadDocument = async (file: File, scope: 'temporary' | 'permanent') => {
    if (file.size > 20 * 1024 * 1024) {
      const msg = 'File size exceeds the 20 MB upload limit. Please upload a PDF, DOCX, or TXT file up to 20 MB.';
      setDocUploadError(msg);
      setChatError(msg);
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'pdf' && ext !== 'docx' && ext !== 'txt') {
      const msg = 'Unsupported file type. Upload a PDF, DOCX, or TXT file.';
      setDocUploadError(msg);
      setChatError(msg);
      return;
    }

    if (isDemoMode) {
      setDocUploadError('');
      setChatError('');
      const targetConvId =
        scope === 'temporary' ? await ensureConversation(file.name.replace(/\.[^/.]+$/, '')) : '';
      const syntheticId = generateId('doc');
      const syntheticDoc: DocumentRecord = {
        id: syntheticId,
        ownerId: DEMO_UID,
        name: file.name.slice(0, 255),
        fileType: ext,
        sizeBytes: file.size,
        scope,
        conversationId: targetConvId,
        status: 'uploading',
        chunkCount: 0,
        pageCount: 0,
        errorMessage: '',
        indexMode: 'lexical',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setDocuments((prev) => [syntheticDoc, ...prev]);
      window.setTimeout(() => {
        setDocuments((prev) =>
          prev.map((d) => (d.id === syntheticId ? { ...d, status: 'processing', updatedAt: Date.now() } : d))
        );
      }, 180);
      window.setTimeout(() => {
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === syntheticId
              ? {
                  ...d,
                  status: 'indexed',
                  chunkCount: Math.max(2, Math.min(24, Math.ceil(file.size / 12000))),
                  pageCount: Math.max(1, Math.min(12, Math.ceil(file.size / 60000))),
                  updatedAt: Date.now(),
                }
              : d
          )
        );
      }, 450);
      return;
    }

    if (!user?.uid) return;
    const uid = user.uid;
    setUploadingDoc(true);
    setDocUploadError('');
    setChatError('');

    const docId = generateId('doc');
    let docCreated = false;
    let finished = false;
    let processingUpdatePromise: Promise<void> | null = null;
    let targetConvId = activeConversationId || '';

    try {
      if (scope === 'temporary' && !targetConvId) {
        targetConvId = await ensureConversation(file.name.replace(/\.[^/.]+$/, ''));
      }

      await setDoc(doc(db, 'users', uid, 'documents', docId), {
        ownerId: uid,
        name: file.name.slice(0, 255),
        fileType: ext,
        sizeBytes: file.size,
        scope,
        conversationId: targetConvId.slice(0, 128),
        status: 'uploading',
        chunkCount: 0,
        pageCount: 0,
        errorMessage: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      docCreated = true;

      const uploaded = await uploadDocumentForRag({
        file,
        documentId: docId,
        scope,
        conversationId: targetConvId,
        onPhaseChange: (phase) => {
          if (phase === 'processing' && docCreated && !finished) {
            processingUpdatePromise = updateDoc(doc(db, 'users', uid, 'documents', docId), {
              status: 'processing',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        },
      });

      finished = true;
      if (processingUpdatePromise) {
        await processingUpdatePromise;
      }

      await updateDoc(doc(db, 'users', uid, 'documents', docId), {
        status: 'indexed',
        chunkCount: uploaded.chunkCount,
        pageCount: uploaded.pageCount,
        errorMessage: '',
        storagePath: uploaded.storagePath.slice(0, 500),
        indexMode: uploaded.indexMode,
        updatedAt: serverTimestamp(),
      });

      // Persist extracted chunks + embeddings under /users/{uid}/documents/{docId}/chunks/{chunkId}
      const chunksToSave = uploaded.chunks.slice(0, 500);
      for (let i = 0; i < chunksToSave.length; i += 350) {
        const batch = writeBatch(db);
        const slice = chunksToSave.slice(i, i + 350);
        for (const chunk of slice) {
          const safeChunkId = chunk.chunkId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
          batch.set(doc(db, 'users', uid, 'documents', docId, 'chunks', safeChunkId), {
            ownerId: uid,
            documentId: docId,
            documentName: uploaded.name.slice(0, 255),
            scope: uploaded.scope,
            conversationId: uploaded.conversationId.slice(0, 128),
            pageOrSection: (chunk.pageOrSection || 'Section 1').slice(0, 100),
            text: chunk.text.slice(0, 4000),
            embedding: Array.isArray(chunk.embedding) ? chunk.embedding.slice(0, 4096) : [],
            embeddingProvider: chunk.embeddingProvider || uploaded.indexMode || 'lexical',
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      void writeUsageLog(uid, {
        action: 'document_upload',
        provider:
          uploaded.indexMode === 'gemini' || uploaded.indexMode === 'openai'
            ? uploaded.indexMode
            : 'system',
        model: uploaded.indexMode,
        status: 'success',
        tokenCount: 0,
        tokenSource: 'unavailable',
        costAvailable: false,
        executedAtIso: uploaded.executedAtIso || new Date().toISOString(),
        latencyMs: uploaded.latencyMs ?? 0,
        toolsUsed: ['Document RAG'],
        errorMessage: '',
      });
    } catch (err) {
      finished = true;
      if (processingUpdatePromise) {
        await processingUpdatePromise;
      }

      const msg = err instanceof Error ? err.message : 'Document upload failed.';
      setDocUploadError(msg);
      setChatError(msg);

      void writeUsageLog(uid, {
        action: 'document_upload',
        provider: 'system',
        model: 'extractor',
        status: 'error',
        tokenCount: 0,
        tokenSource: 'unavailable',
        costAvailable: false,
        executedAtIso: new Date().toISOString(),
        latencyMs: 0,
        toolsUsed: [],
        errorMessage: msg.slice(0, 500),
      });

      try {
        if (docCreated) {
          await updateDoc(doc(db, 'users', uid, 'documents', docId), {
            status: 'failed',
            errorMessage: msg.slice(0, 500),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'users', uid, 'documents', docId), {
            ownerId: uid,
            name: file.name.slice(0, 255),
            fileType: ext,
            sizeBytes: file.size,
            scope,
            conversationId: scope === 'temporary' ? targetConvId.slice(0, 128) : '',
            status: 'failed',
            chunkCount: 0,
            pageCount: 0,
            errorMessage: msg.slice(0, 500),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore secondary failure
      }
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (isDemoMode) {
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      return;
    }
    if (!user?.uid) return;
    const uid = user.uid;
    try {
      await deleteDocumentVectorsApi(docId).catch(() => {});
      const chunkSnap = await getDocs(
        query(collection(db, 'users', uid, 'documents', docId, 'chunks'), where('ownerId', '==', uid), limit(400))
      );
      const batch = writeBatch(db);
      chunkSnap.docs.forEach((c) => batch.delete(c.ref));
      batch.delete(doc(db, 'users', uid, 'documents', docId));
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/documents/${docId}`);
    }
  };

  const handleChatWithDocument = (docItem: DocumentRecord) => {
    if (docItem.scope === 'temporary' && docItem.conversationId) {
      handleSelectConversation(docItem.conversationId);
    } else {
      setActiveView('chat');
    }
  };

  // Core Chat Send & Streaming
  const runTurn = async (
    convId: string,
    historyForRequest: Array<{ role: 'user' | 'assistant'; content: string }>,
    gmailRequested: boolean
  ) => {
    if (isDemoMode) {
      const latestPrompt = historyForRequest[historyForRequest.length - 1]?.content || '';
      setIsStreaming(true);
      setStreamingText('');
      setStreamingStatus('Simulating Demo Mode response...');
      setStreamingTools([]);
      setStreamingCitations([]);
      setChatError('');

      const synthetic = generateDemoChatReply({
        prompt: latestPrompt,
        provider,
        model,
        webSearchMode,
        gmailRequested,
        docs: activeConversationDocs,
      });

      demoTimeoutRef.current = window.setTimeout(() => {
        setIsStreaming(false);
        setStreamingText('');
        setStreamingStatus('');
        const assistantMsg: ChatMessage = {
          id: generateId('msg'),
          ownerId: DEMO_UID,
          conversationId: convId,
          role: 'assistant',
          content: synthetic.fullText,
          provider,
          model,
          toolsUsed: synthetic.toolsUsed,
          citations: synthetic.citations,
          attachments: [],
          tokenCount: 0,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          tokenSource: 'unavailable',
          estimatedCostUsd: null,
          estimatedCostInr: null,
          costAvailable: false,
          toolCallCount: synthetic.toolsUsed.length,
          executedAtIso: new Date().toISOString(),
          latencyMs: synthetic.latencyMs,
          createdAt: Date.now(),
        };
        setDemoMessagesByConv((prev) => ({
          ...prev,
          [convId]: [...(prev[convId] || []), assistantMsg],
        }));
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? { ...c, messageCount: historyForRequest.length + 1, updatedAt: Date.now() }
              : c
          )
        );
      }, 350);
      return;
    }

    if (!user?.uid) return;
    const uid = user.uid;

    setIsStreaming(true);
    setStreamingText('');
    setStreamingStatus('Connecting to harness...');
    setStreamingTools([]);
    setStreamingCitations([]);
    setChatError('');

    const abortController = new AbortController();
    streamAbortRef.current = abortController;

    let accumulatedSummary = activeConversation?.summary ?? '';
    let accumulatedSummaryCount = activeConversation?.summaryUpToMessageCount ?? 0;

    await streamChatCompletion(
      {
        conversationId: convId,
        provider,
        model,
        messages: historyForRequest,
        priorSummary: accumulatedSummary,
        summaryUpToMessageCount: accumulatedSummaryCount,
        webSearchMode,
        gmailToolRequested: gmailRequested,
        attachedDocumentIds: activeConversationDocs.map((d) => d.id).slice(0, 10),
        customInstructions: {
          aboutYou: preferences.aboutYou,
          communicationStyle: preferences.communicationStyle,
          responseFormat: preferences.responseFormat,
          aiRole: preferences.aiRole,
          additionalInstructions: preferences.additionalInstructions,
        },
      },
      {
        onStatus: (msg) => setStreamingStatus(msg),
        onDelta: (delta) => setStreamingText((prev) => prev + delta),
        onToolUsed: (tool) =>
          setStreamingTools((prev) => (prev.includes(tool) ? prev : [...prev, tool])),
        onCitations: (cits) => setStreamingCitations((prev) => [...prev, ...cits]),
        onSummary: (summary, upToCount) => {
          accumulatedSummary = summary;
          accumulatedSummaryCount = upToCount;
        },
        onDone: async (payload) => {
          setIsStreaming(false);
          setStreamingText('');
          setStreamingStatus('');

          if (!payload.fullText.trim()) return;

          const assistantMsgId = generateId('msg');
          const msgPath = `users/${uid}/conversations/${convId}/messages/${assistantMsgId}`;
          const executedAtIso = (payload.executedAtIso || new Date().toISOString()).slice(0, 64);
          const inputTokens =
            typeof payload.inputTokens === 'number' ? Math.max(0, Math.round(payload.inputTokens)) : null;
          const outputTokens =
            typeof payload.outputTokens === 'number' ? Math.max(0, Math.round(payload.outputTokens)) : null;
          const totalTokens =
            typeof payload.totalTokens === 'number' ? Math.max(0, Math.round(payload.totalTokens)) : null;

          try {
            await setDoc(doc(db, 'users', uid, 'conversations', convId, 'messages', assistantMsgId), {
              ownerId: uid,
              conversationId: convId,
              role: 'assistant',
              content: payload.fullText.slice(0, 100000),
              provider: payload.provider,
              model: payload.model.slice(0, 100),
              toolsUsed: payload.toolsUsed.slice(0, 10),
              citations: payload.citations.slice(0, 25),
              attachments: [],
              tokenCount: Math.max(0, Math.round(payload.tokenCount || 0)),
              inputTokens,
              outputTokens,
              totalTokens,
              tokenSource: payload.tokenSource || 'unavailable',
              estimatedCostUsd:
                typeof payload.estimatedCostUsd === 'number'
                  ? Math.max(0, payload.estimatedCostUsd)
                  : null,
              estimatedCostInr:
                typeof payload.estimatedCostInr === 'number'
                  ? Math.max(0, payload.estimatedCostInr)
                  : null,
              costAvailable: Boolean(payload.costAvailable),
              toolCallCount: Math.max(0, Math.round(payload.toolCallCount ?? payload.toolsUsed.length)),
              executedAtIso,
              latencyMs: Math.max(0, Math.round(payload.latencyMs)),
              createdAt: serverTimestamp(),
            });

            await updateDoc(doc(db, 'users', uid, 'conversations', convId), {
              summary: (payload.summary || accumulatedSummary).slice(0, 12000),
              summaryUpToMessageCount: payload.summaryUpToMessageCount || accumulatedSummaryCount,
              messageCount: historyForRequest.length + 1,
              updatedAt: serverTimestamp(),
            });

            void writeUsageLog(uid, {
              action: 'chat',
              provider: payload.provider,
              model: payload.model,
              status: 'success',
              tokenCount: payload.tokenCount || 0,
              inputTokens,
              outputTokens,
              totalTokens,
              tokenSource: payload.tokenSource || 'unavailable',
              estimatedCostUsd: payload.estimatedCostUsd ?? null,
              estimatedCostInr: payload.estimatedCostInr ?? null,
              costAvailable: Boolean(payload.costAvailable),
              toolCallCount: payload.toolCallCount ?? payload.toolsUsed.length,
              executedAtIso,
              latencyMs: payload.latencyMs,
              toolsUsed: payload.toolsUsed,
              errorMessage: '',
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, msgPath);
          }
        },
        onError: (errMsg) => {
          setIsStreaming(false);
          setStreamingText('');
          setStreamingStatus('');
          setChatError(errMsg);

          void writeUsageLog(uid, {
            action: 'chat',
            provider,
            model,
            status: 'error',
            tokenCount: 0,
            tokenSource: 'unavailable',
            costAvailable: false,
            executedAtIso: new Date().toISOString(),
            latencyMs: 0,
            toolsUsed: [],
            errorMessage: errMsg.slice(0, 500),
          });
        },
      },
      abortController.signal,
      gmailAccessToken
    );
  };

  const handleSendMessage = async (text: string, gmailRequested: boolean) => {
    if (isStreaming) return;
    if (!isDemoMode && !user?.uid) return;
    setChatError('');

    const convId = await ensureConversation(text.slice(0, 80));
    const userMsgId = generateId('msg');
    const attachmentsPayload: MessageAttachment[] = activeConversationDocs
      .filter((d) => d.scope === 'temporary' && d.conversationId === convId)
      .slice(0, 10)
      .map((d) => ({
        id: d.id,
        name: d.name,
        fileType: d.fileType,
        sizeBytes: d.sizeBytes,
        scope: d.scope,
      }));

    if (isDemoMode) {
      const userMsg: ChatMessage = {
        id: userMsgId,
        ownerId: DEMO_UID,
        conversationId: convId,
        role: 'user',
        content: text.slice(0, 100000),
        provider: 'user',
        model: 'user',
        toolsUsed: [],
        citations: [],
        attachments: attachmentsPayload,
        tokenCount: 0,
        latencyMs: 0,
        createdAt: Date.now(),
      };
      const existingMsgs = demoMessagesByConv[convId] || [];
      const nextMsgs = [...existingMsgs, userMsg];
      setDemoMessagesByConv((prev) => ({ ...prev, [convId]: nextMsgs }));
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId ? { ...c, messageCount: nextMsgs.length, updatedAt: Date.now() } : c
        )
      );
      await runTurn(
        convId,
        nextMsgs.map((m) => ({ role: m.role, content: m.content })),
        gmailRequested
      );
      return;
    }

    const uid = user!.uid;
    try {
      await setDoc(doc(db, 'users', uid, 'conversations', convId, 'messages', userMsgId), {
        ownerId: uid,
        conversationId: convId,
        role: 'user',
        content: text.slice(0, 100000),
        provider: 'user',
        model: 'user',
        toolsUsed: [],
        citations: [],
        attachments: attachmentsPayload,
        tokenCount: 0,
        latencyMs: 0,
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'users', uid, 'conversations', convId), {
        summary: activeConversation?.summary ?? '',
        summaryUpToMessageCount: activeConversation?.summaryUpToMessageCount ?? 0,
        messageCount: messages.length + 1,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}/conversations/${convId}/messages/${userMsgId}`);
      return;
    }

    const history = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: text },
    ];
    await runTurn(convId, history, gmailRequested);
  };

  const handleStopGeneration = () => {
    streamAbortRef.current?.abort();
    if (demoTimeoutRef.current) {
      window.clearTimeout(demoTimeoutRef.current);
      demoTimeoutRef.current = null;
    }
    setIsStreaming(false);
    setStreamingStatus('');
    if (!isDemoMode && streamingText.trim() && user?.uid && activeConversationId) {
      const uid = user.uid;
      const convId = activeConversationId;
      const msgId = generateId('msg');
      void setDoc(doc(db, 'users', uid, 'conversations', convId, 'messages', msgId), {
        ownerId: uid,
        conversationId: convId,
        role: 'assistant',
        content: `${streamingText.trim()}\n\n_[Generation stopped]_`.slice(0, 100000),
        provider,
        model: model.slice(0, 100),
        toolsUsed: streamingTools.slice(0, 10),
        citations: streamingCitations.slice(0, 25),
        attachments: [],
        tokenCount: 0,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        tokenSource: 'unavailable',
        estimatedCostUsd: null,
        estimatedCostInr: null,
        costAvailable: false,
        toolCallCount: streamingTools.length,
        executedAtIso: new Date().toISOString(),
        latencyMs: 0,
        createdAt: serverTimestamp(),
      });
      setStreamingText('');
    }
  };

  const handleRegenerateLast = async () => {
    if (!activeConversationId || messages.length === 0 || isStreaming) return;
    const last = messages[messages.length - 1];
    if (last.role !== 'assistant') return;

    const trimmedHistory = messages
      .slice(0, -1)
      .map((m) => ({ role: m.role, content: m.content }));

    if (isDemoMode) {
      setDemoMessagesByConv((prev) => ({
        ...prev,
        [activeConversationId]: (prev[activeConversationId] || []).slice(0, -1),
      }));
      await runTurn(activeConversationId, trimmedHistory, gmailToolEnabled);
      return;
    }

    if (!user?.uid) return;
    const uid = user.uid;
    const convId = activeConversationId;
    try {
      await deleteDoc(doc(db, 'users', uid, 'conversations', convId, 'messages', last.id));
      await runTurn(convId, trimmedHistory, gmailToolEnabled);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/conversations/${convId}/messages/${last.id}`);
    }
  };

  const handleConnectGmailOAuth = async (accessToken: string, emailHint?: string) => {
    if (isDemoMode || !user?.uid) return;
    const status = await connectGmailOAuthSession(accessToken, emailHint);
    setGmailOAuthStatus(status);
    setGmailToolEnabled(true);
    if (status.encryptedEnvelope) {
      await syncEncryptedCredentialToFirestore(user.uid, status.encryptedEnvelope);
    }
    await syncConnectedAppToFirestore(user.uid, 'gmail', {
      connected: status.connected,
      accountLabel: status.email,
      authMethod: 'oauth',
      permissionsScope: 'https://www.googleapis.com/auth/gmail.readonly',
    });
    void writeUsageLog(user.uid, {
      action: 'gmail_sync',
      provider: 'gmail',
      model: 'oauth-readonly',
      status: 'success',
      tokenCount: 0,
      latencyMs: 0,
      toolsUsed: ['Gmail Read-Only OAuth'],
      errorMessage: '',
    });
  };

  const handleQuickGmailOAuthConnect = async () => {
    if (isDemoMode || !user?.uid) return;
    const token = await connectGmail(user.email || undefined);
    if (token) {
      await handleConnectGmailOAuth(token, user.email || undefined);
    }
  };

  const handleExchangeOfflineCode = async () => {
    if (isDemoMode || !user?.uid) return;
    const status = await fetchGmailStatus();
    setGmailOAuthStatus(status);
    setGmailToolEnabled(status.connected);
    if (status.encryptedEnvelope) {
      await syncEncryptedCredentialToFirestore(user.uid, status.encryptedEnvelope);
    }
    await syncConnectedAppToFirestore(user.uid, 'gmail', {
      connected: status.connected,
      accountLabel: status.email,
      authMethod: status.connected ? 'oauth' : 'none',
      permissionsScope: status.connected ? 'https://www.googleapis.com/auth/gmail.readonly' : '',
    });
  };

  const handleDisconnectGmailOAuth = async () => {
    if (isDemoMode || !user?.uid) return;
    const status = await disconnectGmailOAuth(gmailAccessToken);
    setGmailOAuthStatus(status);
    await deleteEncryptedCredentialFromFirestore(user.uid, 'gmail_oauth');
    await syncConnectedAppToFirestore(user.uid, 'gmail', {
      connected: false,
      accountLabel: '',
      authMethod: 'none',
      permissionsScope: '',
    });
  };

  const handleGenerateTodayBrief = async () => {
    if (isDemoMode || !user?.uid) return;
    const uid = user.uid;
    setGeneratingBrief(true);
    setBriefError('');
    try {
      const targetProvider = profile?.defaultProvider || provider;
      const targetModel = profile?.defaultModel || model;
      const timezone = briefSchedule.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const result = await generateDailyBriefApi({
        timezone,
        provider: targetProvider,
        model: targetModel,
        gmailAccessToken,
      });

      setDailyBriefs((prev) => {
        const filtered = prev.filter((b) => b.briefDate !== result.brief.briefDate);
        return [result.brief, ...filtered].sort((a, b) => b.briefDate.localeCompare(a.briefDate));
      });

      if (!result.alreadyExisted) {
        await persistBriefToFirestoreOnce(uid, result.brief);
        void writeUsageLog(uid, {
          action: 'daily_brief',
          provider: result.brief.provider,
          model: result.brief.model,
          status: result.brief.status === 'failed' ? 'error' : 'success',
          tokenCount: result.brief.tokenCount,
          inputTokens: result.brief.inputTokens ?? null,
          outputTokens: result.brief.outputTokens ?? null,
          totalTokens: result.brief.totalTokens ?? null,
          tokenSource: result.brief.tokenSource,
          estimatedCostUsd: result.brief.estimatedCostUsd ?? null,
          estimatedCostInr: result.brief.estimatedCostInr ?? null,
          costAvailable: result.brief.costAvailable,
          toolCallCount: result.brief.provider === 'system' ? 0 : 1,
          executedAtIso: result.brief.executedAtIso,
          latencyMs: result.brief.latencyMs,
          toolsUsed: result.brief.provider === 'system' ? [] : ['Gmail 24h Analysis'],
          errorMessage: '',
        });
      }

      const updatedSched = await fetchBriefScheduleConfig(timezone).catch(() => null);
      if (updatedSched) {
        setBriefSchedule(updatedSched);
        await persistScheduleToFirestore(uid, updatedSched);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate Daily Brief.';
      setBriefError(msg);
      void writeUsageLog(uid, {
        action: 'daily_brief',
        provider: profile?.defaultProvider || provider,
        model: profile?.defaultModel || model,
        status: 'error',
        tokenCount: 0,
        tokenSource: 'unavailable',
        costAvailable: false,
        executedAtIso: new Date().toISOString(),
        latencyMs: 0,
        toolsUsed: ['Gmail 24h Analysis'],
        errorMessage: msg.slice(0, 500),
      });
    } finally {
      setGeneratingBrief(false);
    }
  };

  const handleSaveBriefSchedule = async (
    patch: Partial<Pick<BriefScheduleConfig, 'enabled' | 'timeHHMM' | 'timezone' | 'recurringConsent'>>
  ) => {
    if (isDemoMode) {
      setBriefSchedule((prev) => ({
        ...prev,
        ...patch,
        consentAtIso: patch.recurringConsent
          ? prev.consentAtIso || new Date().toISOString()
          : patch.recurringConsent === false
            ? ''
            : prev.consentAtIso,
      }));
      return;
    }
    if (!user?.uid) return;
    const saved = await updateBriefScheduleConfig({
      ...patch,
      defaultProvider: profile?.defaultProvider || provider,
      defaultModel: profile?.defaultModel || model,
    });
    setBriefSchedule(saved);
    await persistScheduleToFirestore(user.uid, saved);
  };

  const handleAskAboutEmail = (promptText: string) => {
    setGmailToolEnabled(true);
    setActiveView('chat');
    void handleSendMessage(promptText, true);
  };

  // Auth loading / unauthenticated gate (bypassed only when user explicitly enters Explore Demo)
  if (!isDemoMode && (!authReady || !user)) {
    return <OnboardingView loading={!authReady} />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-[#0B0C10] text-slate-900 dark:text-slate-100">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        activeView={activeView}
        onSelectView={setActiveView}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {activeView === 'chat' && (
        <ChatView
          isDemoMode={isDemoMode}
          onExitDemo={exitDemoMode}
          messages={messages}
          streamingText={streamingText}
          streamingStatus={streamingStatus}
          streamingTools={streamingTools}
          streamingCitations={streamingCitations}
          isStreaming={isStreaming}
          chatError={chatError}
          uploadError={docUploadError}
          provider={provider}
          model={model}
          modelsByProvider={modelsByProvider}
          keyStatuses={keyStatuses}
          configStatus={configStatus}
          webSearchMode={webSearchMode}
          gmailToolEnabled={gmailToolEnabled}
          gmailOAuthStatus={gmailOAuthStatus}
          gmailConnectedEmail={isDemoMode ? DEMO_GMAIL_STATUS.email : gmailConnectedEmail}
          gmailConnecting={gmailConnecting}
          gmailError={gmailError}
          attachedDocs={activeConversationDocs}
          uploadingAttachment={uploadingDoc}
          onChangeModel={(prov, mod) => void handleChangeModel(prov, mod)}
          onChangeWebSearchMode={setWebSearchMode}
          onToggleGmailTool={() => setGmailToolEnabled((v) => !v)}
          onConnectGmailOAuthQuick={handleQuickGmailOAuthConnect}
          onAttachFile={handleUploadDocument}
          onRemoveAttachedDoc={(docId) => void handleDeleteDocument(docId)}
          onSendMessage={handleSendMessage}
          onStopGeneration={handleStopGeneration}
          onRegenerateLast={handleRegenerateLast}
          onNavigateToKeys={() => setActiveView('settings')}
          onNavigateToApps={() => setActiveView('apps')}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
      )}

      {activeView === 'daily-brief' && (
        <DailyBriefView
          isDemoMode={isDemoMode}
          onExitDemo={exitDemoMode}
          briefs={dailyBriefs}
          schedule={briefSchedule}
          gmailStatus={gmailOAuthStatus}
          configStatus={configStatus}
          keyStatuses={keyStatuses}
          defaultProvider={isDemoMode ? DEMO_PROFILE.defaultProvider : profile?.defaultProvider || provider}
          defaultModel={isDemoMode ? DEMO_PROFILE.defaultModel : profile?.defaultModel || model}
          generating={generatingBrief}
          briefError={briefError}
          onGenerateToday={handleGenerateTodayBrief}
          onSaveSchedule={handleSaveBriefSchedule}
          onNavigateToApps={() => setActiveView('apps')}
          onNavigateToSettings={() => setActiveView('settings')}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
      )}

      {activeView === 'knowledge' && (
        <KnowledgeBaseView
          isDemoMode={isDemoMode}
          onExitDemo={exitDemoMode}
          documents={documents}
          geminiKeyStatus={keyStatuses.gemini}
          openaiKeyStatus={keyStatuses.openai}
          activeConversationId={activeConversationId}
          uploading={uploadingDoc}
          uploadError={docUploadError}
          onUploadDocument={handleUploadDocument}
          onDeleteDocument={handleDeleteDocument}
          onChatWithDocument={handleChatWithDocument}
          onNavigateToKeys={() => setActiveView('settings')}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
      )}

      {activeView === 'apps' && (
        <ConnectedAppsView
          configStatus={configStatus}
          tavilyStatus={keyStatuses.tavily}
          gmailOAuthStatus={gmailOAuthStatus}
          onConnectGmailOAuth={handleConnectGmailOAuth}
          onExchangeOfflineCode={handleExchangeOfflineCode}
          onDisconnectGmailOAuth={handleDisconnectGmailOAuth}
          onSaveKey={handleSaveKey}
          onValidateKey={handleValidateKey}
          onRemoveKey={handleRemoveKey}
          onAskAboutEmail={handleAskAboutEmail}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
      )}

      {activeView === 'settings' && (
        <SettingsView
          isDemoMode={isDemoMode}
          onExitDemo={exitDemoMode}
          keyStatuses={keyStatuses}
          configStatus={configStatus}
          preferences={preferences}
          defaultProvider={isDemoMode ? DEMO_PROFILE.defaultProvider : profile?.defaultProvider || 'gemini'}
          defaultModel={isDemoMode ? DEMO_PROFILE.defaultModel : profile?.defaultModel || 'gemini-4-hydrogen'}
          modelsByProvider={modelsByProvider}
          onSaveKey={handleSaveKey}
          onValidateKey={handleValidateKey}
          onRemoveKey={handleRemoveKey}
          onSavePreferences={handleSavePreferences}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />
      )}
    </div>
  );
}
