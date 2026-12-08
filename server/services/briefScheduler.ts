import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ProviderId } from '../config/models.ts';

export interface BriefScheduleRecord {
  uid: string;
  userEmail: string;
  enabled: boolean;
  timeHHMM: string; // 24h format "07:00"
  timezone: string; // IANA timezone e.g. "Asia/Kolkata"
  recurringConsent: boolean;
  consentAtIso: string;
  defaultProvider: ProviderId;
  defaultModel: string;
  lastRunDate: string; // YYYY-MM-DD
  lastStatus: 'idle' | 'ready' | 'no_emails' | 'failed';
  lastError: string;
  updatedAtIso: string;
}

export interface JobClaimRecord {
  key: string; // `${uid}::${briefDate}`
  uid: string;
  briefDate: string;
  status: 'in_progress' | 'completed' | 'failed';
  claimToken: string;
  claimedAtMs: number;
  claimExpiresAtMs: number;
  completedAtIso?: string;
  errorMessage?: string;
}

interface SchedulerStateFile {
  schedules: Record<string, BriefScheduleRecord>;
  claims: Record<string, JobClaimRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SCHEDULER_FILE = path.resolve(DATA_DIR, 'brief-scheduler.json');
const JOB_LEASE_MS = 3 * 60 * 1000;

let inMemoryMutex = false;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readState(): SchedulerStateFile {
  ensureDataDir();
  if (!fs.existsSync(SCHEDULER_FILE)) {
    return { schedules: {}, claims: {} };
  }
  try {
    const raw = fs.readFileSync(SCHEDULER_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SchedulerStateFile>;
    return {
      schedules: parsed.schedules && typeof parsed.schedules === 'object' ? parsed.schedules : {},
      claims: parsed.claims && typeof parsed.claims === 'object' ? parsed.claims : {},
    };
  } catch {
    return { schedules: {}, claims: {} };
  }
}

function writeState(state: SchedulerStateFile): void {
  ensureDataDir();
  const tmpFile = `${SCHEDULER_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, SCHEDULER_FILE);
}

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isValidTimeHHMM(val: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

export function getLocalDateAndTime(timezone: string, now: Date = new Date()): { dateStr: string; timeHHMM: string } {
  const safeTz = isValidTimezone(timezone) ? timezone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  const minute = map.minute || '00';
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeHHMM: `${hour}:${minute}`,
  };
}

export function getDefaultSchedule(uid: string, userEmail = '', timezone = 'UTC'): BriefScheduleRecord {
  return {
    uid,
    userEmail,
    enabled: false,
    timeHHMM: '07:00',
    timezone: isValidTimezone(timezone) ? timezone : 'UTC',
    recurringConsent: false,
    consentAtIso: '',
    defaultProvider: 'gemini',
    defaultModel: 'gemini-4-hydrogen',
    lastRunDate: '',
    lastStatus: 'idle',
    lastError: '',
    updatedAtIso: new Date().toISOString(),
  };
}

export function getBriefSchedule(uid: string, fallbackEmail = '', fallbackTz = 'UTC'): BriefScheduleRecord {
  const state = readState();
  return state.schedules[uid] || getDefaultSchedule(uid, fallbackEmail, fallbackTz);
}

export function upsertBriefSchedule(
  uid: string,
  patch: {
    userEmail?: string;
    enabled?: boolean;
    timeHHMM?: string;
    timezone?: string;
    recurringConsent?: boolean;
    defaultProvider?: ProviderId;
    defaultModel?: string;
  }
): BriefScheduleRecord {
  const state = readState();
  const current = state.schedules[uid] || getDefaultSchedule(uid, patch.userEmail || '', patch.timezone || 'UTC');

  const nextConsent =
    typeof patch.recurringConsent === 'boolean' ? patch.recurringConsent : current.recurringConsent;
  const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled;

  if (nextEnabled && !nextConsent) {
    throw new Error('Explicit consent for recurring API consumption is required before enabling scheduled briefings.');
  }

  const nextTime = patch.timeHHMM ? patch.timeHHMM.trim() : current.timeHHMM;
  if (!isValidTimeHHMM(nextTime)) {
    throw new Error('Briefing time must be in 24-hour HH:mm format (e.g. 07:00).');
  }

  const nextTz = patch.timezone ? patch.timezone.trim() : current.timezone;
  if (!isValidTimezone(nextTz)) {
    throw new Error('Invalid IANA timezone identifier.');
  }

  const consentAtIso =
    nextConsent && !current.recurringConsent
      ? new Date().toISOString()
      : nextConsent
        ? current.consentAtIso || new Date().toISOString()
        : '';

  const updated: BriefScheduleRecord = {
    ...current,
    userEmail: patch.userEmail?.trim() || current.userEmail,
    enabled: nextEnabled,
    timeHHMM: nextTime,
    timezone: nextTz,
    recurringConsent: nextConsent,
    consentAtIso,
    defaultProvider: patch.defaultProvider || current.defaultProvider,
    defaultModel: patch.defaultModel?.trim() || current.defaultModel,
    updatedAtIso: new Date().toISOString(),
  };

  state.schedules[uid] = updated;
  writeState(state);
  return updated;
}

export function claimBriefJob(
  uid: string,
  briefDate: string,
  nowMs: number = Date.now()
): { acquired: true; claimToken: string } | { acquired: false; reason: 'already_completed' | 'in_progress' | 'busy' } {
  if (inMemoryMutex) {
    return { acquired: false, reason: 'busy' };
  }
  inMemoryMutex = true;
  try {
    const state = readState();
    const key = `${uid}::${briefDate}`;
    const existing = state.claims[key];

    if (existing) {
      if (existing.status === 'completed') {
        return { acquired: false, reason: 'already_completed' };
      }
      if (existing.status === 'in_progress' && existing.claimExpiresAtMs > nowMs) {
        return { acquired: false, reason: 'in_progress' };
      }
    }

    const claimToken = crypto.randomUUID();
    state.claims[key] = {
      key,
      uid,
      briefDate,
      status: 'in_progress',
      claimToken,
      claimedAtMs: nowMs,
      claimExpiresAtMs: nowMs + JOB_LEASE_MS,
    };
    writeState(state);
    return { acquired: true, claimToken };
  } finally {
    inMemoryMutex = false;
  }
}

export function finishBriefJob(params: {
  uid: string;
  briefDate: string;
  claimToken: string;
  outcome: 'ready' | 'no_emails' | 'failed';
  errorMessage?: string;
}): void {
  const state = readState();
  const key = `${params.uid}::${params.briefDate}`;
  const claim = state.claims[key];

  if (claim && claim.claimToken === params.claimToken) {
    if (params.outcome === 'failed') {
      claim.status = 'failed';
      claim.errorMessage = (params.errorMessage || 'Briefing failed').slice(0, 400);
      claim.claimExpiresAtMs = 0;
    } else {
      claim.status = 'completed';
      claim.completedAtIso = new Date().toISOString();
      claim.errorMessage = '';
    }
    state.claims[key] = claim;
  }

  const sched = state.schedules[params.uid];
  if (sched) {
    sched.lastRunDate = params.outcome === 'failed' ? sched.lastRunDate : params.briefDate;
    sched.lastStatus = params.outcome;
    sched.lastError = params.outcome === 'failed' ? (params.errorMessage || '').slice(0, 400) : '';
    sched.updatedAtIso = new Date().toISOString();
    state.schedules[params.uid] = sched;
  }

  writeState(state);
}

export function isScheduleDue(schedule: BriefScheduleRecord, now: Date = new Date()): {
  due: boolean;
  localDate: string;
  localTime: string;
} {
  const { dateStr, timeHHMM } = getLocalDateAndTime(schedule.timezone, now);
  if (!schedule.enabled || !schedule.recurringConsent) {
    return { due: false, localDate: dateStr, localTime: timeHHMM };
  }
  if (schedule.lastRunDate === dateStr) {
    return { due: false, localDate: dateStr, localTime: timeHHMM };
  }
  return {
    due: timeHHMM >= schedule.timeHHMM,
    localDate: dateStr,
    localTime: timeHHMM,
  };
}

export async function runDueDailyBriefs(params: {
  now?: Date;
  executeForUser: (schedule: BriefScheduleRecord, briefDate: string) => Promise<'ready' | 'no_emails'>;
}): Promise<{
  checked: number;
  executed: number;
  skippedDuplicate: number;
  failed: number;
  results: Array<{ uid: string; briefDate: string; status: string; error?: string }>;
}> {
  const now = params.now ?? new Date();
  const state = readState();
  const allSchedules = Object.values(state.schedules);

  let executed = 0;
  let skippedDuplicate = 0;
  let failed = 0;
  const results: Array<{ uid: string; briefDate: string; status: string; error?: string }> = [];

  for (const sched of allSchedules) {
    const dueCheck = isScheduleDue(sched, now);
    if (!dueCheck.due) continue;

    const claim = claimBriefJob(sched.uid, dueCheck.localDate, now.getTime());
    if (!claim.acquired) {
      skippedDuplicate++;
      results.push({
        uid: sched.uid,
        briefDate: dueCheck.localDate,
        status: `skipped_${claim.reason}`,
      });
      continue;
    }

    try {
      const outcome = await params.executeForUser(sched, dueCheck.localDate);
      finishBriefJob({
        uid: sched.uid,
        briefDate: dueCheck.localDate,
        claimToken: claim.claimToken,
        outcome,
      });
      executed++;
      results.push({ uid: sched.uid, briefDate: dueCheck.localDate, status: outcome });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scheduled Daily Brief execution failed.';
      finishBriefJob({
        uid: sched.uid,
        briefDate: dueCheck.localDate,
        claimToken: claim.claimToken,
        outcome: 'failed',
        errorMessage: msg,
      });
      failed++;
      results.push({ uid: sched.uid, briefDate: dueCheck.localDate, status: 'failed', error: msg });
    }
  }

  return {
    checked: allSchedules.length,
    executed,
    skippedDuplicate,
    failed,
    results,
  };
}
