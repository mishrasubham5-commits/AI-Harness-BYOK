# Firestore Security Specification — BYOK AI Harness

## 1. Data Invariants
1. **Strict User Isolation**: Every collection under `/users/{userId}` is readable and writable exclusively by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Ownership Integrity**: Every user-owned document (`UserPreferences`, `Conversation`, `Message`, `DocumentRecord`, `DocumentChunk`, `EncryptedCredential`, `ConnectedApp`, `DailyBriefReport`, `BriefSchedule`, `EvaluationResult`, `UsageLog`) must declare `ownerId == request.auth.uid` on creation and keep `ownerId` immutable on updates.
3. **Referential & Path Integrity**: All document IDs (`userId`, `conversationId`, `messageId`, `documentId`, `chunkId`, `briefId`, `evalId`, `logId`) must match `^[a-zA-Z0-9_\-]+$` with length `1..128`. `dailyBriefs/{briefId}` requires `briefId == briefDate` (`^\d{4}-\d{2}-\d{2}$`). `briefSchedules/{scheduleId}` restricts writes to `scheduleId == 'default'`.
4. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation, `createdAt` is immutable, and `updatedAt` must equal `request.time` on updates.
5. **No Plaintext Secrets in Firestore**: `credentials` stores only AES-256-GCM encrypted envelopes (`iv`, `authTag`, `ciphertext`) generated server-side and masked `keyHint`s for `['gemini', 'openai', 'anthropic', 'tavily', 'gmail_oauth']`—never plaintext API keys or passwords.
6. **Bounded Arrays & Strings**: All strings enforce explicit `.size()` bounds and all lists (`toolsUsed`, `citations`, `attachments`, `topics`, `importantEmails`, `careerOpportunities`, `upcomingEvents`, `categories`, `skippedEmails`, `embedding`) enforce `.size()` and element-type guards.
7. **Terminal State Locking & Immutability**: Once a `DocumentRecord` reaches `indexed`, `completed`, or `failed`, its state cannot be mutated. `DailyBriefReport`, `EvaluationResult`, `UsageLog`, and `Message` records are immutable (`allow update: if false`). `BriefSchedule` requires `recurringConsent == true` whenever `enabled == true`.
8. **Personal Memory Retired**: Obsolete `/users/{userId}/memories` records can only be listed and deleted by the owner for safe cleanup; `get`, `create`, and `update` are denied.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Read (`GET /users/otherUid`)**: Authenticated user reads another user's profile/email. -> `PERMISSION_DENIED`
2. **Cross-User List (`LIST /users/otherUid/conversations`)**: Authenticated user lists another user's conversations. -> `PERMISSION_DENIED`
3. **Unverified Email Write**: Authenticated token with `email_verified: false` creates a conversation. -> `PERMISSION_DENIED`
4. **Shadow Field Injection (`isAdmin: true`)**: Create `UserProfile` with extra ghost field `isAdmin: true`. -> `PERMISSION_DENIED`
5. **Owner Spoofing**: Create `Conversation` under `/users/myUid/conversations/c1` with `ownerId: "otherUid"`. -> `PERMISSION_DENIED`
6. **ID Poisoning**: Create `Conversation` with 500-character ID or slashes/dots. -> `PERMISSION_DENIED`
7. **Timestamp Forgery**: Create `UsageLog` with client-supplied `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`
8. **Immutable Brief / UsageLog Tampering**: Attempt to update an existing `DailyBriefReport` (regenerating same-day briefing) or update an immutable `UsageLog`. -> `PERMISSION_DENIED`
9. **Orphaned Subcollection Creation**: Create a `Message` under a missing `conversationId` or a `DocumentChunk` under a missing `documentId`. -> `PERMISSION_DENIED`
10. **Oversized Payload / Consent Bypass**: Create `DailyBriefReport` with >40,000-char `summaryMarkdown` or enable `BriefSchedule` without `recurringConsent == true`. -> `PERMISSION_DENIED`
11. **Array Type Poisoning / Unbounded List**: Create `Message` with 20 `toolsUsed` entries (> 10 max) or non-string element. -> `PERMISSION_DENIED`
12. **Retired Memory Creation & Terminal Document Bypass**: Attempt to create `/users/myUid/memories/m1` or update a `completed` `DocumentRecord`. -> `PERMISSION_DENIED`
