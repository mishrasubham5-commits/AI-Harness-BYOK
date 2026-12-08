import type {
  BriefScheduleConfig,
  ChatMessage,
  CitationItem,
  Conversation,
  DailyBriefReport,
  DocumentRecord,
  EvaluationResult,
  GmailConnectionStatus,
  GmailEmailPreview,
  KeyStatus,
  ProviderId,
  ServerConfigStatus,
  UsageLogRecord,
  UserPreferences,
  VaultKeyId,
  WebSearchMode,
} from '../types/workspace';

export const DEMO_UID = 'demo_guest_workspace';

export const DEMO_PROFILE = {
  uid: DEMO_UID,
  email: 'demo@ai-harness.local',
  displayName: 'Guest Explorer (Demo)',
  defaultProvider: 'gemini' as ProviderId,
  defaultModel: 'gemini-4-hydrogen',
  theme: 'dark' as const,
};

export const DEMO_PREFERENCES: UserPreferences = {
  ownerId: DEMO_UID,
  aiRole: 'Principal full-stack systems engineer and technical reviewer',
  aboutYou:
    'Evaluating the BYOK AI Harness with synthetic sample data (no live API calls or personal data).',
  communicationStyle: 'Direct, structured, and analytical. Lead with clear recommendations.',
  responseFormat: 'Use markdown tables for comparisons and cite synthetic sources inline.',
  additionalInstructions: 'Keep responses concise and list action items clearly.',
};

export const DEMO_CONFIG_STATUS: ServerConfigStatus = {
  tavilyConfigured: true,
  persistentEncryptionSecret: true,
  envEncryptionSecretConfigured: true,
  gmailConfigured: true,
  gmailStatus: 'demo_mode',
  gmailPublicOAuthEnabled: false,
  gmailLiveAccessAllowed: true,
  gmailAccessReason: 'Explore Demo displays synthetic Gmail fixtures without live OAuth calls.',
  offlineOAuthConfigured: false,
  schedulerConfigured: false,
};

export const DEMO_KEY_STATUSES: Record<VaultKeyId, KeyStatus> = {
  openai: {
    provider: 'openai',
    status: 'connected',
    keyHint: '••••demo',
    errorMessage: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  gemini: {
    provider: 'gemini',
    status: 'connected',
    keyHint: '••••demo',
    errorMessage: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  anthropic: {
    provider: 'anthropic',
    status: 'connected',
    keyHint: '••••demo',
    errorMessage: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  tavily: {
    provider: 'tavily',
    status: 'connected',
    keyHint: '••••demo',
    errorMessage: '',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
};

export const DEMO_GMAIL_STATUS: GmailConnectionStatus = {
  connected: true,
  email: 'maya.lin@demo-workspace.local',
  authMethod: 'oauth',
  hasOfflineRefresh: true,
  scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
  errorMessage: '',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

export const DEMO_GMAIL_EMAILS: GmailEmailPreview[] = [
  {
    id: 'demo_mail_1',
    threadId: 'demo_thread_1',
    subject: 'Q4 Security & Vault Architecture Sign-off (Synthetic)',
    from: 'security-team@demo-corp.local',
    date: 'Today · 06:42',
    snippet: 'AES-256-GCM credential envelopes and per-UID Firestore isolation passed all checks.',
    bodyText:
      'Team — the persistent AES-256-GCM credential envelope audit passed. Confirm Q4 rollout owner by Dec 10 and upload the final vendor checklist PDF.',
    isUnread: true,
  },
  {
    id: 'demo_mail_2',
    threadId: 'demo_thread_2',
    subject: 'Payment Alert: AWS Cloud Billing Charged INR 4,250.00 (Synthetic)',
    from: 'billing@demo-cloud.local',
    date: 'Yesterday · 19:15',
    snippet: 'Receipt #INV-9981 for monthly compute cluster usage.',
    bodyText: 'Your card ending 4412 was charged INR 4,250.00 for Invoice INV-9981.',
    isUnread: true,
  },
  {
    id: 'demo_mail_3',
    threadId: 'demo_thread_3',
    subject: 'Refund Processed: Cloud Sandbox Credit INR 750.00 (Synthetic)',
    from: 'refunds@demo-cloud.local',
    date: 'Yesterday · 20:05',
    snippet: 'A refund of INR 750.00 has been initiated to your original payment method.',
    bodyText: 'Refund Reference REF-3021 for INR 750.00 has been processed.',
    isUnread: false,
  },
  {
    id: 'demo_mail_4',
    threadId: 'demo_thread_4',
    subject: 'Staff AI Systems Engineer — Interview Scheduling (Synthetic)',
    from: 'recruiting@demo-labs.local',
    date: 'Yesterday · 15:30',
    snippet: 'Following up on your systems architecture conversation—share availability for Thursday.',
    bodyText: 'Hi Maya, we would love to schedule the final systems panel for Thursday at 3:00 PM IST.',
    isUnread: true,
  },
];

const nowMs = Date.now();

export const DEMO_DOCUMENTS: DocumentRecord[] = [
  {
    id: 'demo_doc_arch',
    ownerId: DEMO_UID,
    name: 'Q3_AI_Strategy_Memo.pdf',
    fileType: 'pdf',
    sizeBytes: 1_468_006,
    scope: 'permanent',
    conversationId: '',
    status: 'indexed',
    chunkCount: 18,
    pageCount: 6,
    errorMessage: '',
    indexMode: 'lexical',
    createdAt: nowMs - 3_600_000,
    updatedAt: nowMs - 3_600_000,
  },
  {
    id: 'demo_doc_sla',
    ownerId: DEMO_UID,
    name: 'Vendor_SLA_Checklist.docx',
    fileType: 'docx',
    sizeBytes: 839_680,
    scope: 'permanent',
    conversationId: '',
    status: 'indexed',
    chunkCount: 11,
    pageCount: 4,
    errorMessage: '',
    indexMode: 'lexical',
    createdAt: nowMs - 86_400_000,
    updatedAt: nowMs - 86_400_000,
  },
];

export const DEMO_CONVERSATIONS: Conversation[] = [
  {
    id: 'demo_conv_1',
    ownerId: DEMO_UID,
    title: 'Q3 AI Strategy & Model Comparison',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    summary: '',
    summaryUpToMessageCount: 0,
    messageCount: 2,
    createdAt: nowMs - 1_800_000,
    updatedAt: nowMs - 1_800_000,
  },
  {
    id: 'demo_conv_2',
    ownerId: DEMO_UID,
    title: 'Vendor SLA & Inbox Action Items',
    provider: 'openai',
    model: 'gpt-4o',
    summary: '',
    summaryUpToMessageCount: 0,
    messageCount: 2,
    createdAt: nowMs - 90_000_000,
    updatedAt: nowMs - 90_000_000,
  },
];

export const DEMO_MESSAGES_BY_CONV: Record<string, ChatMessage[]> = {
  demo_conv_1: [
    {
      id: 'demo_msg_1',
      ownerId: DEMO_UID,
      conversationId: 'demo_conv_1',
      role: 'user',
      content: 'Compare Gemini 4 Hydrogen and GPT-4o based on our Q3 AI Strategy Memo.',
      provider: 'user',
      model: 'user',
      toolsUsed: [],
      citations: [],
      attachments: [],
      tokenCount: 0,
      latencyMs: 0,
      createdAt: nowMs - 1_800_000,
    },
    {
      id: 'demo_msg_2',
      ownerId: DEMO_UID,
      conversationId: 'demo_conv_1',
      role: 'assistant',
      content: `_[Synthetic Demo Response — no live LLM or external API calls were made]_

Based on **Q3_AI_Strategy_Memo.pdf**, here is how the two default workspace models compare for your BYOK routing:

| Dimension | Gemini 4 Hydrogen | GPT-4o |
| --- | --- | --- |
| Best Use Case | Fast synthesis, RAG grounding, daily chat | Deep multimodal code & structured extraction |
| Tool Calling | Automatic Web + Gmail + Doc RAG | Automatic Web + Gmail + Doc RAG |
| Key Custody | User AES-256-GCM encrypted key | User AES-256-GCM encrypted key |

**Recommendation:** Use **Gemini 4 Hydrogen** as the fast default for document synthesis and switch to **GPT-4o** or **Gemini 4 Neon** directly from the model dropdown whenever deeper reasoning is needed.`,
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      toolsUsed: ['Knowledge Base RAG'],
      citations: [
        {
          id: 'doc1',
          type: 'document',
          title: 'Q3_AI_Strategy_Memo.pdf',
          source: 'Page 2',
        },
      ],
      attachments: [],
      tokenCount: 0,
      totalTokens: null,
      tokenSource: 'unavailable',
      estimatedCostInr: null,
      costAvailable: false,
      executedAtIso: new Date(nowMs - 1_795_000).toISOString(),
      latencyMs: 640,
      createdAt: nowMs - 1_795_000,
    },
  ],
  demo_conv_2: [
    {
      id: 'demo_msg_3',
      ownerId: DEMO_UID,
      conversationId: 'demo_conv_2',
      role: 'user',
      content: 'Check my unread demo emails and summarize the Vendor SLA action items.',
      provider: 'user',
      model: 'user',
      toolsUsed: [],
      citations: [],
      attachments: [],
      tokenCount: 0,
      latencyMs: 0,
      createdAt: nowMs - 90_000_000,
    },
    {
      id: 'demo_msg_4',
      ownerId: DEMO_UID,
      conversationId: 'demo_conv_2',
      role: 'assistant',
      content: `_[Synthetic Demo Response — simulated inbox & document context]_

### Action Items
1. **Security & Vault Sign-off:** Confirm Q4 rollout owner with Security Team (reported unread today).
2. **Vendor SLA Renewal (Due Friday):** Verify Section 4.2 in \`Vendor_SLA_Checklist.docx\` confirms **99.95% uptime** and **SOC 2 Type II** coverage.`,
      provider: 'openai',
      model: 'gpt-4o',
      toolsUsed: ['Gmail Read-Only', 'Knowledge Base RAG'],
      citations: [
        {
          id: 'mail1',
          type: 'gmail',
          title: 'Vendor SLA Renewal — Due Friday (Synthetic)',
          source: 'procurement@demo-corp.local',
        },
        {
          id: 'doc2',
          type: 'document',
          title: 'Vendor_SLA_Checklist.docx',
          source: 'Section 4.2',
        },
      ],
      attachments: [],
      tokenCount: 0,
      totalTokens: null,
      tokenSource: 'unavailable',
      estimatedCostInr: null,
      costAvailable: false,
      executedAtIso: new Date(nowMs - 89_995_000).toISOString(),
      latencyMs: 520,
      createdAt: nowMs - 89_995_000,
    },
  ],
};

export const DEMO_BRIEF_SCHEDULE: BriefScheduleConfig = {
  uid: DEMO_UID,
  ownerId: DEMO_UID,
  enabled: true,
  timeHHMM: '07:00',
  timezone: 'Asia/Kolkata',
  recurringConsent: true,
  consentAtIso: '2026-12-01T01:30:00.000Z',
  defaultProvider: 'gemini',
  defaultModel: 'gemini-4-hydrogen',
  lastRunDate: '2026-12-08',
  lastStatus: 'ready',
  lastError: '',
};

export const DEMO_DAILY_BRIEFS: DailyBriefReport[] = [
  {
    id: 'brief_2026-12-08',
    ownerId: DEMO_UID,
    briefDate: '2026-12-08',
    timezone: 'Asia/Kolkata',
    title: 'Daily Brief — 2026-12-08 (Synthetic Demo)',
    status: 'ready',
    kpis: {
      totalEmails: 8,
      importantEmails: 2,
      requiredActions: 2,
      detectedPayments: 3,
    },
    executiveSummary:
      'Reviewed 8 synthetic emails from the previous 24 hours (1 OTP verification message excluded automatically). Highlights include a Q4 security sign-off action item due Dec 10, one deduplicated cloud billing payment alongside an INR 750 credit refund, an insurance policy renewal notice, and an engineering panel invitation.',
    importantEmails: [
      {
        title: 'Q4 Security & Vault Architecture Sign-off',
        summary: 'AES-256-GCM envelope checks passed; Q4 rollout owner confirmation and checklist PDF upload requested.',
        importance: 'high',
        requiredAction: 'Confirm Q4 rollout owner and upload signed vendor checklist',
        deadline: 'Dec 10, 2026',
        reference: {
          messageId: 'demo_mail_1',
          subject: 'Q4 Security & Vault Architecture Sign-off (Synthetic)',
          from: 'security-team@demo-corp.local',
          date: 'Today · 06:42',
        },
      },
      {
        title: 'Health Insurance Policy Annual Renewal Notice',
        summary: 'Upcoming policy renewal invoice issued for Policy #HLT-8821.',
        importance: 'medium',
        requiredAction: 'Verify coverage limits before auto-debit',
        deadline: 'Dec 14, 2026',
        reference: {
          messageId: 'demo_mail_ins_1',
          subject: 'Annual Policy Renewal Notice #HLT-8821 (Synthetic)',
          from: 'renewals@demo-insure.local',
          date: 'Yesterday · 18:10',
        },
      },
    ],
    financialUpdates: {
      disclaimer: 'Email-derived, not verified bank transactions',
      payments: [
        {
          kind: 'payment',
          merchant: 'Demo Cloud Compute',
          amount: 4250,
          currency: 'INR',
          dateLabel: 'Yesterday · 19:15',
          statusNote: 'Duplicate card-alert notification merged into 1 entry',
          referenceId: 'inv-9981',
          duplicateCount: 2,
          duplicateMessageIds: ['demo_mail_2', 'demo_mail_2_dup'],
          reference: {
            messageId: 'demo_mail_2',
            subject: 'Payment Alert: AWS Cloud Billing Charged INR 4,250.00 (Synthetic)',
            from: 'billing@demo-cloud.local',
            date: 'Yesterday · 19:15',
          },
        },
      ],
      refunds: [
        {
          kind: 'refund',
          merchant: 'Demo Cloud Sandbox Credit',
          amount: 750,
          currency: 'INR',
          dateLabel: 'Yesterday · 20:05',
          statusNote: 'Refund initiated to original payment method',
          referenceId: 'ref-3021',
          duplicateCount: 1,
          duplicateMessageIds: ['demo_mail_3'],
          reference: {
            messageId: 'demo_mail_3',
            subject: 'Refund Processed: Cloud Sandbox Credit INR 750.00 (Synthetic)',
            from: 'refunds@demo-cloud.local',
            date: 'Yesterday · 20:05',
          },
        },
      ],
      insurance: [
        {
          kind: 'insurance',
          merchant: 'Demo Health Assurance',
          amount: 12400,
          currency: 'INR',
          dateLabel: 'Dec 14, 2026 (Due)',
          statusNote: 'Annual renewal premium notice',
          referenceId: 'hlt-8821',
          duplicateCount: 1,
          duplicateMessageIds: ['demo_mail_ins_1'],
          reference: {
            messageId: 'demo_mail_ins_1',
            subject: 'Annual Policy Renewal Notice #HLT-8821 (Synthetic)',
            from: 'renewals@demo-insure.local',
            date: 'Yesterday · 18:10',
          },
        },
      ],
      subscriptions: [
        {
          kind: 'subscription',
          merchant: 'GitHub Pro Workspace',
          amount: 10,
          currency: 'USD',
          dateLabel: 'Yesterday · 12:00',
          statusNote: 'Monthly developer plan renewal',
          referenceId: 'gh-sub-11',
          duplicateCount: 1,
          duplicateMessageIds: ['demo_mail_sub_1'],
          reference: {
            messageId: 'demo_mail_sub_1',
            subject: 'GitHub Pro Monthly Receipt $10.00 (Synthetic)',
            from: 'noreply@demo-github.local',
            date: 'Yesterday · 12:00',
          },
        },
      ],
      totalsByCurrency: [
        {
          currency: 'INR',
          paymentsTotal: 4250,
          refundsTotal: 750,
          insuranceTotal: 12400,
          subscriptionsTotal: 0,
          netOutflow: 15900,
        },
        {
          currency: 'USD',
          paymentsTotal: 0,
          refundsTotal: 0,
          insuranceTotal: 0,
          subscriptionsTotal: 10,
          netOutflow: 10,
        },
      ],
      deduplicatedDuplicatesCount: 1,
    },
    careerOpportunities: [
      {
        organization: 'Demo AI Labs',
        roleOrTopic: 'Staff AI Systems Engineer — Final Panel',
        summary: 'Recruiting coordinator asked for availability for a 60-minute systems architecture panel.',
        nextStep: 'Reply with Thursday afternoon interview slots',
        reference: {
          messageId: 'demo_mail_4',
          subject: 'Staff AI Systems Engineer — Interview Scheduling (Synthetic)',
          from: 'recruiting@demo-labs.local',
          date: 'Yesterday · 15:30',
        },
      },
    ],
    upcomingEvents: [
      {
        title: 'Q4 Security Rollout Sign-off Deadline',
        whenLabel: 'Dec 10, 2026',
        category: 'deadline',
        summary: 'Confirm rollout owner and attach checklist PDF.',
        reference: {
          messageId: 'demo_mail_1',
          subject: 'Q4 Security & Vault Architecture Sign-off (Synthetic)',
          from: 'security-team@demo-corp.local',
          date: 'Today · 06:42',
        },
      },
      {
        title: 'Staff AI Systems Engineer Panel Slot',
        whenLabel: 'Thu · 3:00 PM IST (Proposed)',
        category: 'meeting',
        summary: 'Proposed final systems engineering panel.',
        reference: {
          messageId: 'demo_mail_4',
          subject: 'Staff AI Systems Engineer — Interview Scheduling (Synthetic)',
          from: 'recruiting@demo-labs.local',
          date: 'Yesterday · 15:30',
        },
      },
    ],
    categories: [
      { category: 'Security & Work', count: 2, unreadCount: 1 },
      { category: 'Financial & Billing', count: 4, unreadCount: 1 },
      { category: 'Career & Recruiting', count: 1, unreadCount: 1 },
      { category: 'Subscriptions', count: 1, unreadCount: 0 },
    ],
    skippedEmails: [
      {
        id: 'demo_mail_otp_1',
        subject: 'Your one-time verification code is ****** (Synthetic)',
        from: 'security@demo-bank.local',
        date: 'Today · 05:12',
        reason: 'otp_or_verification',
        detail: 'Excluded one-time passcode (OTP) or 2FA verification email.',
      },
    ],
    skippedCount: 1,
    emailsAnalysed: 8,
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    executedAtIso: '2026-12-08T01:30:04.000Z',
    latencyMs: 2450,
    inputTokens: 1620,
    outputTokens: 480,
    totalTokens: 2100,
    tokenCount: 2100,
    tokenSource: 'unavailable',
    estimatedCostUsd: null,
    estimatedCostInr: null,
    costAvailable: false,
    summaryMarkdown: 'Synthetic Daily Brief preview for 2026-12-08.',
    topics: ['Action Items', 'Payments', 'Refunds', 'Insurance', 'Subscriptions', 'Career', 'Deadlines'],
    sourceCount: 8,
  },
  {
    id: 'brief_2026-12-07',
    ownerId: DEMO_UID,
    briefDate: '2026-12-07',
    timezone: 'Asia/Kolkata',
    title: 'Daily Brief — 2026-12-07 (Synthetic Demo)',
    status: 'no_emails',
    kpis: {
      totalEmails: 0,
      importantEmails: 0,
      requiredActions: 0,
      detectedPayments: 0,
    },
    executiveSummary:
      'No eligible non-OTP, non-spam emails arrived in the previous 24 hours (2 automated OTP messages were excluded). No LLM call was invoked.',
    importantEmails: [],
    financialUpdates: {
      disclaimer: 'Email-derived, not verified bank transactions',
      payments: [],
      refunds: [],
      insurance: [],
      subscriptions: [],
      totalsByCurrency: [],
      deduplicatedDuplicatesCount: 0,
    },
    careerOpportunities: [],
    upcomingEvents: [],
    categories: [],
    skippedEmails: [
      {
        id: 'demo_mail_otp_2',
        subject: 'Sign-in verification code (Synthetic)',
        from: 'auth@demo-cloud.local',
        date: 'Dec 7 · 04:18',
        reason: 'otp_or_verification',
        detail: 'Excluded one-time passcode (OTP) or 2FA verification email.',
      },
    ],
    skippedCount: 1,
    emailsAnalysed: 0,
    provider: 'system',
    model: 'none (0 eligible emails)',
    executedAtIso: '2026-12-07T01:30:01.000Z',
    latencyMs: 0,
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    tokenCount: 0,
    tokenSource: 'unavailable',
    estimatedCostUsd: null,
    estimatedCostInr: null,
    costAvailable: false,
    summaryMarkdown: '0 eligible emails — LLM skipped.',
    topics: [],
    sourceCount: 0,
  },
];

export const DEMO_EVALUATIONS: EvaluationResult[] = [
  {
    id: 'demo_eval_1',
    ownerId: DEMO_UID,
    suiteName: 'RAG Grounding Check (Synthetic)',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    promptText: 'Cite uptime target from Vendor_SLA_Checklist.docx',
    responseText: '99.95% availability under Section 4.2.',
    score: 96,
    latencyMs: 420,
    tokenCount: 84,
    passed: true,
    notes: 'Synthetic demo benchmark entry.',
  },
];

export const DEMO_USAGE_LOGS: UsageLogRecord[] = [
  {
    id: 'demo_usage_1',
    ownerId: DEMO_UID,
    action: 'chat',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    status: 'success',
    tokenCount: 164,
    latencyMs: 640,
    toolsUsed: ['Knowledge Base RAG'],
    errorMessage: '',
  },
];

export function generateDemoChatReply(params: {
  prompt: string;
  provider: ProviderId;
  model: string;
  webSearchMode: WebSearchMode;
  gmailRequested: boolean;
  docs: DocumentRecord[];
}): {
  fullText: string;
  toolsUsed: string[];
  citations: CitationItem[];
  tokenCount: number;
  latencyMs: number;
} {
  const lower = params.prompt.toLowerCase();
  const toolsUsed: string[] = [];
  const citations: CitationItem[] = [];

  const asksEmail =
    params.gmailRequested || /\b(email|gmail|inbox|unread|thread|procurement|security|payment|refund)\b/i.test(lower);
  const asksWeb =
    params.webSearchMode === 'on' ||
    (params.webSearchMode === 'auto' &&
      /\b(news|recent|today|latest|headline|current|weather|market)\b/i.test(lower));
  const asksDocs =
    params.docs.length > 0 &&
    (/\b(pdf|doc|document|memo|sla|file|summarize|knowledge|contract)\b/i.test(lower) || !asksWeb);

  const sections: string[] = [
    `_[Explore Demo Mode: synthetic response generated locally using ${params.model} (${params.provider}) with zero external API calls.]_`,
  ];

  if (asksDocs && params.docs.length > 0) {
    toolsUsed.push('Knowledge Base RAG');
    const firstDoc = params.docs[0];
    citations.push({
      id: 'doc_demo',
      type: 'document',
      title: firstDoc.name,
      source: 'Section 1 (Synthetic)',
    });
    sections.push(
      `### Document Grounding\nReferenced **${firstDoc.name}** (${firstDoc.chunkCount} synthetic chunks): key deliverables prioritize strict per-user data isolation, persistent AES-256-GCM credential envelopes, and multi-provider BYOK routing.`
    );
  }

  if (asksEmail) {
    toolsUsed.push('Gmail Read-Only');
    citations.push({
      id: 'mail_demo',
      type: 'gmail',
      title: DEMO_GMAIL_EMAILS[0].subject,
      source: DEMO_GMAIL_EMAILS[0].from,
    });
    sections.push(
      `### Synthetic Inbox Summary\n- **${DEMO_GMAIL_EMAILS[0].subject}**: ${DEMO_GMAIL_EMAILS[0].snippet}\n- **${DEMO_GMAIL_EMAILS[1].subject}**: ${DEMO_GMAIL_EMAILS[1].snippet}`
    );
  }

  if (asksWeb) {
    toolsUsed.push('Tavily Web Search');
    citations.push({
      id: '1',
      type: 'web',
      title: 'Synthetic Industry Digest (Demo Search Result)',
      source: 'https://example.com/demo-web-digest',
    });
    sections.push(
      `### Synthetic Web Context [1]\nIn live signed-in mode, **Web: Auto** automatically queries Tavily with your own key for recent headlines and real-time sources.`
    );
  }

  if (toolsUsed.length === 0) {
    sections.push(
      `You asked: **"${params.prompt.slice(0, 160)}"**\n\nSign in with Google anytime to save real conversations to Firestore, encrypt your own OpenAI/Gemini/Tavily keys, and upload real PDFs up to 20 MB.`
    );
  }

  const fullText = sections.join('\n\n');
  return {
    fullText,
    toolsUsed,
    citations,
    tokenCount: 0,
    latencyMs: 420,
  };
}
