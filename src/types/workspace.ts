export type ProviderId = 'gemini' | 'openai' | 'anthropic';
export type VaultKeyId = ProviderId | 'tavily';
export type InternalVaultSlot = VaultKeyId | 'gmail_oauth';
export type WebSearchMode = 'auto' | 'on' | 'off';
export type ThemeMode = 'dark' | 'light';
export type WorkspaceView = 'chat' | 'daily-brief' | 'knowledge' | 'apps' | 'settings';
export type TokenSource = 'reported' | 'unavailable';

export interface ModelOption {
  id: string;
  name: string;
  provider: ProviderId;
  description: string;
  supportsTools: boolean;
}

export interface EncryptedEnvelope {
  provider: InternalVaultSlot;
  iv: string;
  authTag: string;
  ciphertext: string;
  keyHint: string;
  status: 'connected' | 'invalid' | 'disconnected';
  errorMessage: string;
  updatedAt: string;
}

export interface EncryptedCredentialRecord extends EncryptedEnvelope {
  id?: string;
  ownerId: string;
}

export interface ConnectedAppRecord {
  ownerId: string;
  appId: 'gmail' | 'tavily';
  connected: boolean;
  accountLabel: string;
  authMethod: 'oauth' | 'api_key' | 'none';
  permissionsScope: string;
  updatedAt?: unknown;
}

export interface KeyStatus {
  provider: VaultKeyId;
  status: 'connected' | 'invalid' | 'disconnected';
  keyHint: string;
  errorMessage: string;
  updatedAt: string;
  encryptedEnvelope?: EncryptedEnvelope;
}

export interface CitationItem {
  id: string;
  type: 'web' | 'document' | 'gmail';
  title: string;
  source: string;
}

export interface GmailEmailPreview {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  bodyText: string;
  isUnread: boolean;
}

export interface GmailConnectionStatus {
  connected: boolean;
  email: string;
  authMethod: 'oauth' | 'none';
  hasOfflineRefresh?: boolean;
  scopes?: string[];
  errorMessage: string;
  updatedAt: string;
  encryptedEnvelope?: EncryptedEnvelope;
}

export interface MessageAttachment {
  id: string;
  name: string;
  fileType: 'pdf' | 'docx' | 'txt';
  sizeBytes: number;
  scope: 'temporary' | 'permanent';
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  provider: ProviderId | 'user';
  model: string;
  toolsUsed: string[];
  citations: CitationItem[];
  attachments: MessageAttachment[];
  tokenCount: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  tokenSource?: TokenSource;
  estimatedCostUsd?: number | null;
  estimatedCostInr?: number | null;
  costAvailable?: boolean;
  toolCallCount?: number;
  executedAtIso?: string;
  latencyMs: number;
  createdAt?: unknown;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  provider: ProviderId;
  model: string;
  summary: string;
  summaryUpToMessageCount: number;
  messageCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPreferences {
  ownerId: string;
  aboutYou: string;
  communicationStyle: string;
  responseFormat: string;
  aiRole: string;
  additionalInstructions: string;
}

export type DocumentStatus = 'uploading' | 'processing' | 'indexed' | 'completed' | 'failed';

export interface DocumentRecord {
  id: string;
  ownerId: string;
  name: string;
  fileType: 'pdf' | 'docx' | 'txt';
  sizeBytes: number;
  scope: 'temporary' | 'permanent';
  conversationId: string;
  status: DocumentStatus;
  chunkCount: number;
  pageCount: number;
  errorMessage: string;
  storagePath?: string;
  indexMode?: 'gemini' | 'openai' | 'lexical';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocumentChunkRecord {
  chunkId: string;
  ownerId?: string;
  documentId: string;
  documentName: string;
  scope: 'temporary' | 'permanent';
  conversationId: string;
  pageOrSection: string;
  text: string;
  embedding: number[];
  embeddingProvider: 'gemini' | 'openai' | 'lexical';
  createdAt?: unknown;
}

export interface BriefEmailReference {
  messageId: string;
  subject: string;
  from: string;
  date: string;
}

export interface BriefImportantEmail {
  title: string;
  summary: string;
  importance: 'high' | 'medium';
  requiredAction: string;
  deadline: string;
  reference: BriefEmailReference;
}

export interface BriefFinancialItem {
  kind: 'payment' | 'refund' | 'insurance' | 'subscription';
  merchant: string;
  amount: number;
  currency: string;
  dateLabel: string;
  statusNote: string;
  referenceId: string;
  duplicateCount: number;
  duplicateMessageIds: string[];
  reference: BriefEmailReference;
}

export interface BriefCurrencyTotals {
  currency: string;
  paymentsTotal: number;
  refundsTotal: number;
  insuranceTotal: number;
  subscriptionsTotal: number;
  netOutflow: number;
}

export interface BriefFinancialSection {
  disclaimer: string;
  payments: BriefFinancialItem[];
  refunds: BriefFinancialItem[];
  insurance: BriefFinancialItem[];
  subscriptions: BriefFinancialItem[];
  totalsByCurrency: BriefCurrencyTotals[];
  deduplicatedDuplicatesCount: number;
}

export interface BriefCareerItem {
  organization: string;
  roleOrTopic: string;
  summary: string;
  nextStep: string;
  reference: BriefEmailReference;
}

export interface BriefUpcomingEvent {
  title: string;
  whenLabel: string;
  category: 'deadline' | 'meeting' | 'renewal' | 'event';
  summary: string;
  reference: BriefEmailReference;
}

export interface BriefCategoryCount {
  category: string;
  count: number;
  unreadCount: number;
}

export interface BriefSkippedEmail {
  id: string;
  subject: string;
  from: string;
  date: string;
  reason: 'spam_or_trash' | 'otp_or_verification' | 'sensitive_security_code' | 'volume_cap' | 'empty_content';
  detail: string;
}

export interface DailyBriefReport {
  id: string;
  ownerId: string;
  briefDate: string;
  timezone: string;
  title: string;
  status: 'ready' | 'no_emails' | 'failed';
  kpis: {
    totalEmails: number;
    importantEmails: number;
    requiredActions: number;
    detectedPayments: number;
  };
  executiveSummary: string;
  importantEmails: BriefImportantEmail[];
  financialUpdates: BriefFinancialSection;
  careerOpportunities: BriefCareerItem[];
  upcomingEvents: BriefUpcomingEvent[];
  categories: BriefCategoryCount[];
  skippedEmails: BriefSkippedEmail[];
  skippedCount: number;
  emailsAnalysed: number;
  provider: ProviderId | 'system';
  model: string;
  executedAtIso: string;
  latencyMs: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  tokenCount: number;
  tokenSource: TokenSource;
  estimatedCostUsd?: number | null;
  estimatedCostInr?: number | null;
  costAvailable: boolean;
  summaryMarkdown: string;
  topics: string[];
  sourceCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BriefScheduleConfig {
  uid?: string;
  ownerId?: string;
  enabled: boolean;
  timeHHMM: string;
  timezone: string;
  recurringConsent: boolean;
  consentAtIso: string;
  defaultProvider: ProviderId;
  defaultModel: string;
  lastRunDate: string;
  lastStatus: 'idle' | 'ready' | 'no_emails' | 'failed';
  lastError: string;
  updatedAtIso?: string;
}

export interface EvaluationResult {
  id: string;
  ownerId: string;
  suiteName: string;
  provider: ProviderId;
  model: string;
  promptText: string;
  responseText: string;
  score: number;
  latencyMs: number;
  tokenCount: number;
  passed: boolean;
  notes: string;
  createdAt?: unknown;
}

export interface UsageLogRecord {
  id?: string;
  ownerId: string;
  action: 'chat' | 'document_upload' | 'gmail_sync' | 'web_search' | 'evaluation' | 'daily_brief';
  provider: 'gemini' | 'openai' | 'anthropic' | 'tavily' | 'gmail' | 'system';
  model: string;
  status: 'success' | 'error';
  tokenCount: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  tokenSource?: TokenSource;
  estimatedCostUsd?: number | null;
  estimatedCostInr?: number | null;
  costAvailable?: boolean;
  toolCallCount?: number;
  executedAtIso?: string;
  latencyMs: number;
  toolsUsed: string[];
  errorMessage: string;
  createdAt?: unknown;
}

export interface ServerConfigStatus {
  tavilyConfigured: boolean;
  persistentEncryptionSecret: boolean;
  envEncryptionSecretConfigured?: boolean;
  gmailConfigured: boolean;
  gmailStatus: string;
  gmailPublicOAuthEnabled?: boolean;
  gmailLiveAccessAllowed?: boolean;
  gmailAccessReason?: string;
  offlineOAuthConfigured?: boolean;
  schedulerConfigured?: boolean;
}
