import { supabase } from './supabase';

const SYNC_QUEUE_KEY = 'qq_offline_sync_queue_v1';

export type OfflineMutation =
  | {
      type: 'question_progress';
      user_id: string;
      question_title: string;
      is_solved: boolean;
      is_revisit: boolean;
      queuedAt: number;
    }
  | {
      type: 'game_score';
      user_id: string;
      game_type: string;
      score: number;
      speed: number;
      played_at: string;
      queuedAt: number;
    }
  | {
      type: 'activity_log';
      user_id: string;
      checkin_date: string;
      queuedAt: number;
    }
  | {
      type: 'adaptive_math_profile';
      user_id: string;
      payload: Record<string, unknown>;
      queuedAt: number;
    };

type QueueListener = () => void;
const listeners = new Set<QueueListener>();

function notifyListeners(): void {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeSyncQueue(cb: QueueListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getLocalProgressKey(userId: string | null): string {
  return userId ? `qq_question_progress_v2_${userId}` : 'qq_question_progress_v2';
}

export function getLocalActivityKey(userId: string | null): string {
  return userId ? `qq_activity_log_v2_${userId}` : 'qq_activity_log_v2';
}

export function getLocalScoresKey(gameType: string, userId: string | null): string {
  return userId ? `qq_scores_v2_${userId}_${gameType}` : `qq_scores_v2_${gameType}`;
}

export function getLocalAdaptiveKey(userId: string | null): string {
  return userId ? `qq_adaptive_math_v2_${userId}` : 'qq_adaptive_math_v2';
}

export function readSyncQueue(): OfflineMutation[] {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

function writeSyncQueue(items: OfflineMutation[]): void {
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
  notifyListeners();
}

function mutationKey(m: OfflineMutation): string {
  if (m.type === 'question_progress') {
    return `qp:${m.user_id}:${m.question_title}`;
  }
  if (m.type === 'activity_log') {
    return `al:${m.user_id}:${m.checkin_date}`;
  }
  if (m.type === 'adaptive_math_profile') {
    return `amp:${m.user_id}`;
  }
  return `gs:${m.user_id}:${m.game_type}:${m.played_at}`;
}

export function enqueueSyncMutation(mutation: OfflineMutation): void {
  const existing = readSyncQueue();
  const key = mutationKey(mutation);
  const filtered = existing.filter((item) => mutationKey(item) !== key);
  filtered.push(mutation);
  writeSyncQueue(filtered);
}

export function getPendingSyncCount(userId?: string | null): number {
  const items = readSyncQueue();
  if (!userId) return 0;
  return items.filter((item) => item.user_id === userId).length;
}

export function isOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';
  return /failed to fetch|networkerror|network request failed|load failed|offline|timeout/i.test(msg);
}

let flushInFlight: Promise<{ synced: number; remaining: number }> | null = null;

export async function flushSyncQueue(
  userId: string
): Promise<{ synced: number; remaining: number }> {
  if (flushInFlight) return flushInFlight;

  flushInFlight = (async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { synced: 0, remaining: getPendingSyncCount(userId) };
    }

    const queue = readSyncQueue();
    const mine = queue.filter((m) => m.user_id === userId);
    if (mine.length === 0) {
      return { synced: 0, remaining: 0 };
    }

    const others = queue.filter((m) => m.user_id !== userId);
    const failed: OfflineMutation[] = [];
    let synced = 0;

    for (const item of mine) {
      try {
        if (item.type === 'question_progress') {
          const { error } = await supabase.from('question_progress').upsert(
            {
              user_id: item.user_id,
              question_title: item.question_title,
              is_solved: item.is_solved,
              is_revisit: item.is_revisit,
            },
            { onConflict: 'user_id, question_title' }
          );
          if (error) {
            failed.push(item);
          } else {
            synced++;
          }
        } else if (item.type === 'game_score') {
          const { error } = await supabase.from('game_scores').insert({
            user_id: item.user_id,
            game_type: item.game_type,
            score: item.score,
            speed: item.speed,
            played_at: item.played_at,
          });
          if (error) {
            failed.push(item);
          } else {
            synced++;
          }
        } else if (item.type === 'activity_log') {
          const { error } = await supabase.from('activity_logs').insert({
            user_id: item.user_id,
            checkin_date: item.checkin_date,
          });
          // Duplicate check-in (23505) means it's already recorded in Supabase
          if (error && error.code !== '23505') {
            failed.push(item);
          } else {
            synced++;
          }
        } else if (item.type === 'adaptive_math_profile') {
          const { error } = await supabase.auth.updateUser({
            data: { adaptive_math_v2: item.payload },
          });
          if (error) {
            failed.push(item);
          } else {
            synced++;
          }
        }
      } catch {
        failed.push(item);
      }
    }

    // Re-read in case new items were enqueued while flushing
    const latest = readSyncQueue();
    const handledKeys = new Set(mine.map(mutationKey));
    const newlyAdded = latest.filter(
      (item) => item.user_id === userId && !handledKeys.has(mutationKey(item))
    );

    const nextQueue = [...others, ...failed, ...newlyAdded];
    writeSyncQueue(nextQueue);

    return { synced, remaining: failed.length + newlyAdded.length };
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}
