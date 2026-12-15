import { supabase } from '@/lib/supabase';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import {
  enqueueSyncMutation,
  getLocalAdaptiveKey,
  readSyncQueue,
} from '@/lib/offlineSync';
import {
  ADAPTIVE_STORAGE_KEY,
  createDefaultProfile,
  normalizeAdaptiveProfile,
} from './engine';
import {
  ALL_SKILLS,
  type ActivityEntry,
  type AdaptiveProfileState,
  type CognitiveTag,
  type ComboTier,
  type LevelHistoryPoint,
  type SkillId,
  type SpeedTargetPreset,
  type TagStat,
} from './types';

export interface CompactAdaptiveProfile {
  v: 2;
  u: number; // updatedAt epoch ms
  sid: number;
  sk: Record<
    SkillId,
    {
      l: number;
      w: number;
      si: number;
      u: 0 | 1;
      e: 0 | 1;
      sc: number;
      rp: number[];
      lp: number | null; // epoch sec
    }
  >;
  cb: [number, number, ComboTier, number, number];
  ts: Record<string, [number, number, number]>;
  al: Array<[number, number, number]>; // daily-bucketed [dayEpochSec, questions, workload]
  h: Array<[number, number, number, number, number, number, number, number, number, number, number]>;
  cfg: [number, number, number, number, SpeedTargetPreset, 0 | 1, 0 | 1, number | null];
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Compacts AdaptiveProfileState to ~1.5-2.5 KB max so it fits safely in Supabase
 * Auth user_metadata without ever bloating JWT headers.
 */
export function serializeCompactAdaptiveProfile(
  profile: AdaptiveProfileState
): CompactAdaptiveProfile {
  const sk = {} as CompactAdaptiveProfile['sk'];
  for (const id of ALL_SKILLS) {
    const s = profile.skills[id];
    sk[id] = {
      l: r2(s.level),
      w: r2(s.warmLevel),
      si: r2(s.sessionInitial),
      u: s.unlocked ? 1 : 0,
      e: s.enabled ? 1 : 0,
      sc: Math.round(s.solvedCount),
      rp: s.recentPerf.slice(0, 6).map(r2),
      lp: s.lastPlayedAt ? Math.round(new Date(s.lastPlayedAt).getTime() / 1000) : null,
    };
  }

  // Keep up to 24 most informative weakness tags
  const tagEntries = (
    Object.entries(profile.tagStats) as Array<[CognitiveTag, TagStat | undefined]>
  )
    .filter((pair): pair is [CognitiveTag, TagStat] => Boolean(pair[1] && pair[1].attempts > 0))
    .sort((a, b) => b[1].attempts - a[1].attempts)
    .slice(0, 24);
  const ts: Record<string, [number, number, number]> = {};
  for (const [tag, stat] of tagEntries) {
    ts[tag] = [r2(stat.ratioEma), r2(stat.abortEma), Math.round(stat.attempts)];
  }

  // Aggregate activity log by UTC day (keeps last 30 active days cleanly bounded)
  const dayBuckets = new Map<number, { q: number; w: number }>();
  for (const entry of profile.activityLog) {
    const dayStart = Math.floor(entry.epoch / 86400) * 86400;
    const prev = dayBuckets.get(dayStart) ?? { q: 0, w: 0 };
    prev.q += entry.questions;
    prev.w += entry.workload;
    dayBuckets.set(dayStart, prev);
  }
  const al: Array<[number, number, number]> = [...dayBuckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(-30)
    .map(([dayEpoch, v]) => [dayEpoch, Math.round(v.q), r1(v.w)]);

  // Keep last 25 history points for the progression chart
  const h: CompactAdaptiveProfile['h'] = profile.history.slice(-25).map((pt) => [
    pt.round,
    pt.sessionId,
    r2(pt.overallLevel),
    r2(pt.add),
    r2(pt.sub),
    r2(pt.mul),
    r2(pt.div),
    r2(pt.advanced),
    r1(pt.mentalWorkload),
    Math.round(pt.roundPercentile),
    Math.round(new Date(pt.timestamp).getTime() / 1000),
  ]);

  const lastActiveSec = profile.lastActiveAt
    ? Math.round(new Date(profile.lastActiveAt).getTime() / 1000)
    : null;

  return {
    v: 2,
    u: profile.updatedAt || Date.now(),
    sid: profile.sessionId,
    sk,
    cb: [
      profile.combos.next,
      profile.combos.streak,
      profile.combos.bestTier,
      profile.combos.bestLength,
      profile.combos.longestToday,
    ],
    ts,
    al,
    h,
    cfg: [
      Math.round(profile.dailyGoalSec),
      r1(profile.mentalWorkload),
      Math.round(profile.totalRounds),
      Math.round(profile.totalSolved),
      profile.speedPreset,
      profile.touchKeypad ? 1 : 0,
      profile.flipKeypad ? 1 : 0,
      lastActiveSec,
    ],
  };
}

export function deserializeCompactAdaptiveProfile(raw: unknown): AdaptiveProfileState | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<CompactAdaptiveProfile>;
  if (c.v !== 2 || !c.sk || !c.cb || !c.cfg) return null;

  const base = createDefaultProfile(1.0);
  const skills = { ...base.skills };
  for (const id of ALL_SKILLS) {
    const s = c.sk[id];
    if (s) {
      skills[id] = {
        level: Number(s.l) || 1.0,
        warmLevel: Number(s.w) || 1.0,
        sessionInitial: Number(s.si) || Number(s.l) || 1.0,
        unlocked: id === 'add' ? true : Boolean(s.u),
        enabled: Boolean(s.e),
        solvedCount: Number(s.sc) || 0,
        recentPerf: Array.isArray(s.rp) ? s.rp.map(Number) : [],
        lastPlayedAt: s.lp ? new Date(s.lp * 1000).toISOString() : null,
      };
    }
  }

  const tagStats: Partial<Record<CognitiveTag, TagStat>> = {};
  if (c.ts && typeof c.ts === 'object') {
    for (const [tag, tuple] of Object.entries(c.ts)) {
      if (Array.isArray(tuple) && tuple.length >= 3) {
        tagStats[tag as CognitiveTag] = {
          ratioEma: Number(tuple[0]) || 1,
          abortEma: Number(tuple[1]) || 0,
          attempts: Number(tuple[2]) || 0,
          lastSeenAt: c.u || Date.now(),
        };
      }
    }
  }

  const activityLog: ActivityEntry[] = Array.isArray(c.al)
    ? c.al.map(([epoch, questions, workload]) => ({
        epoch: Number(epoch) || 0,
        questions: Number(questions) || 0,
        workload: Number(workload) || 0,
      }))
    : [];

  const history: LevelHistoryPoint[] = Array.isArray(c.h)
    ? c.h.map((pt) => ({
        round: Number(pt[0]) || 0,
        sessionId: Number(pt[1]) || 1,
        overallLevel: Number(pt[2]) || 1,
        add: Number(pt[3]) || 1,
        sub: Number(pt[4]) || 1,
        mul: Number(pt[5]) || 1,
        div: Number(pt[6]) || 1,
        advanced: Number(pt[7]) || 1,
        mentalWorkload: Number(pt[8]) || 0,
        roundPercentile: Number(pt[9]) || 0,
        timestamp: pt[10] ? new Date(Number(pt[10]) * 1000).toISOString() : new Date().toISOString(),
      }))
    : [];

  return normalizeAdaptiveProfile({
    version: 2,
    sessionId: Number(c.sid) || 1,
    skills,
    combos: {
      next: Number(c.cb[0]) || 3,
      streak: Number(c.cb[1]) || 0,
      bestTier: (c.cb[2] as ComboTier) || 'Basic',
      bestLength: Number(c.cb[3]) || 3,
      longestToday: Number(c.cb[4]) || 0,
    },
    tagStats,
    recentKeys: [],
    activityLog,
    dailyGoalSec: Number(c.cfg[0]) || 100,
    mentalWorkload: Number(c.cfg[1]) || 0,
    totalRounds: Number(c.cfg[2]) || 0,
    totalSolved: Number(c.cfg[3]) || 0,
    speedPreset: (c.cfg[4] as SpeedTargetPreset) || 'standard',
    touchKeypad: Boolean(c.cfg[5]),
    flipKeypad: Boolean(c.cfg[6]),
    history,
    lastActiveAt: c.cfg[7] ? new Date(Number(c.cfg[7]) * 1000).toISOString() : null,
    updatedAt: Number(c.u) || Date.now(),
  });
}

function hasProgress(p: AdaptiveProfileState | null): boolean {
  if (!p) return false;
  return (
    p.totalSolved > 0 ||
    p.totalRounds > 0 ||
    (p.updatedAt ?? 0) > 0 ||
    ALL_SKILLS.some((s) => p.skills[s].level > 1.01)
  );
}

/**
 * Loads the local Adaptive Trainer profile for the current user (or guest).
 * If a newly signed-in user has no user-scoped cache yet, seamlessly adopts any
 * existing legacy `qq_adaptive_math_v2` progress.
 */
export function loadLocalAdaptiveProfile(userId: string | null): AdaptiveProfileState {
  const key = getLocalAdaptiveKey(userId);
  const direct = readLocalJSON<AdaptiveProfileState | null>(key, null);
  if (direct && direct.skills) {
    return normalizeAdaptiveProfile(direct);
  }

  if (userId) {
    const legacy = readLocalJSON<AdaptiveProfileState | null>(ADAPTIVE_STORAGE_KEY, null);
    if (legacy && legacy.skills) {
      const normalized = normalizeAdaptiveProfile(legacy);
      if (hasProgress(normalized)) {
        writeLocalJSON(key, normalized);
        return normalized;
      }
    }
  }

  return createDefaultProfile(1.0);
}

/**
 * Saves Adaptive Trainer state locally first (instant offline persistence),
 * then syncs compact snapshot to Supabase Auth user_metadata (or queues offline).
 */
export async function persistAdaptiveProfile(
  profile: AdaptiveProfileState,
  userId: string | null
): Promise<'local' | 'synced' | 'queued'> {
  const stamped: AdaptiveProfileState = {
    ...profile,
    updatedAt: profile.updatedAt || Date.now(),
  };

  writeLocalJSON(getLocalAdaptiveKey(userId), stamped);

  if (!userId) {
    return 'local';
  }

  const compact = serializeCompactAdaptiveProfile(stamped) as unknown as Record<string, unknown>;

  const enqueue = () => {
    enqueueSyncMutation({
      type: 'adaptive_math_profile',
      user_id: userId,
      payload: compact,
      queuedAt: Date.now(),
    });
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueue();
    return 'queued';
  }

  try {
    const { error } = await supabase.auth.updateUser({
      data: { adaptive_math_v2: compact },
    });
    if (error) {
      enqueue();
      return 'queued';
    }
    return 'synced';
  } catch {
    enqueue();
    return 'queued';
  }
}

/**
 * Syncs Adaptive Trainer state with Supabase on mount / reconnect:
 * - If offline edits are queued locally, keeps local (OfflineContext flushes them).
 * - Otherwise fetches the latest user_metadata from Supabase and reconciles by `updatedAt`.
 * - If local has progress and cloud has none (or older), pushes local up to cloud.
 */
export async function syncAdaptiveProfileWithCloud(
  userId: string,
  localProfile: AdaptiveProfileState
): Promise<{ profile: AdaptiveProfileState; source: 'cloud' | 'local-pushed' | 'unchanged' }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { profile: localProfile, source: 'unchanged' };
  }

  // Don't overwrite local state if an offline mutation is still pending upload
  const hasQueuedUpdate = readSyncQueue().some(
    (m) => m.type === 'adaptive_math_profile' && m.user_id === userId
  );
  if (hasQueuedUpdate) {
    return { profile: localProfile, source: 'unchanged' };
  }

  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return { profile: localProfile, source: 'unchanged' };
    }

    const remoteRaw = data.user.user_metadata?.adaptive_math_v2;
    const remote = deserializeCompactAdaptiveProfile(remoteRaw);

    const localTs = localProfile.updatedAt ?? 0;
    const remoteTs = remote?.updatedAt ?? 0;

    if (remote && (remoteTs > localTs || (!hasProgress(localProfile) && hasProgress(remote)))) {
      writeLocalJSON(getLocalAdaptiveKey(userId), remote);
      return { profile: remote, source: 'cloud' };
    }

    if (hasProgress(localProfile) && (!remote || localTs > remoteTs)) {
      const stamped: AdaptiveProfileState = {
        ...localProfile,
        updatedAt: localTs || Date.now(),
      };
      const status = await persistAdaptiveProfile(stamped, userId);
      if (status === 'synced') {
        return { profile: stamped, source: 'local-pushed' };
      }
    }

    return { profile: localProfile, source: 'unchanged' };
  } catch {
    return { profile: localProfile, source: 'unchanged' };
  }
}
