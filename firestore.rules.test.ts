/**
 * Security Rule Verification Harness for BYOK AI Harness
 * Documents the Dirty Dozen invariants enforced by firestore.rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-User Profile Read',
    path: '/users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'isOwner(userId) enforces request.auth.uid == userId',
  },
  {
    id: 2,
    name: 'Cross-User Conversation List',
    path: '/users/victim_uid/conversations',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'allow list checks isOwner(userId) && resource.data.ownerId == request.auth.uid',
  },
  {
    id: 3,
    name: 'Unverified Email Write',
    path: '/users/attacker_uid/conversations/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isSignedIn() requires request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Shadow Field Injection',
    path: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'hasOnly([...]) rejects undocumented fields like isAdmin',
  },
  {
    id: 5,
    name: 'Owner Spoofing on Create',
    path: '/users/attacker_uid/conversations/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidConversation enforces data.ownerId == request.auth.uid',
  },
  {
    id: 6,
    name: 'Path Variable ID Poisoning',
    path: '/users/attacker_uid/conversations/' + 'a'.repeat(200),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId enforces <= 128 chars and ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery on UsageLog',
    path: '/users/attacker_uid/usageLogs/log1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'createdAt == request.time rejects client-forged timestamps',
  },
  {
    id: 8,
    name: 'Immutable DailyBrief & UsageLog Mutation',
    path: '/users/attacker_uid/dailyBriefs/2026-12-08',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'allow update: if false enforces one immutable report per user per day',
  },
  {
    id: 9,
    name: 'Orphaned Message Creation',
    path: '/users/attacker_uid/conversations/missing_conv/messages/msg1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Master Gate get() verifies parent conversation exists and is owned by caller',
  },
  {
    id: 10,
    name: 'BriefSchedule Consent Bypass',
    path: '/users/attacker_uid/briefSchedules/default',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidBriefSchedule enforces recurringConsent == true whenever enabled == true',
  },
  {
    id: 11,
    name: 'Retired Personal Memory Creation',
    path: '/users/attacker_uid/memories/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Personal Memory is retired; allow create: if false blocks new records',
  },
  {
    id: 12,
    name: 'Terminal Document State Bypass',
    path: '/users/attacker_uid/documents/d1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Terminal state lock blocks updates once status is indexed, completed, or failed',
  },
];
