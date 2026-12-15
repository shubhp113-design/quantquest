import { supabase } from './supabase';
import {
  enqueueSyncMutation,
  getLocalScoresKey,
  readSyncQueue,
} from './offlineSync';
import type { GameScore } from '@/types';

export function readLocalJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocalJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getTodayDateString(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function fetchGameScores(
  gameType: string,
  userId: string | null
): Promise<GameScore[]> {
  const localKey = getLocalScoresKey(gameType, userId);
  const localScores = readLocalJSON<GameScore[]>(localKey, []);

  if (!userId || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return localScores;
  }

  try {
    const { data, error } = await supabase
      .from('game_scores')
      .select('*')
      .eq('user_id', userId)
      .eq('game_type', gameType)
      .order('played_at', { ascending: true });

    if (error || !data) {
      return localScores;
    }

    const remote = data as GameScore[];
    // Merge any queued local-only scores that haven't flushed yet
    const queued = readSyncQueue().filter(
      (m) => m.type === 'game_score' && m.user_id === userId && m.game_type === gameType
    );
    const seen = new Set(remote.map((s) => `${s.played_at}|${s.score}|${s.speed}`));
    const merged: GameScore[] = [...remote];
    for (const q of queued) {
      if (q.type !== 'game_score') continue;
      const sig = `${q.played_at}|${q.score}|${q.speed}`;
      if (!seen.has(sig)) {
        merged.push({
          game_type: q.game_type,
          score: q.score,
          speed: q.speed,
          played_at: q.played_at,
        });
      }
    }

    merged.sort((a, b) => a.played_at.localeCompare(b.played_at));
    writeLocalJSON(localKey, merged.slice(-100));
    return merged;
  } catch {
    return localScores;
  }
}

export async function saveGameScore(
  gameType: string,
  userId: string | null,
  score: number,
  speed: number
): Promise<GameScore> {
  const entry: GameScore = {
    game_type: gameType,
    score,
    speed,
    played_at: new Date().toISOString(),
  };

  // Always save locally first for instant offline persistence
  const localKey = getLocalScoresKey(gameType, userId);
  const existing = readLocalJSON<GameScore[]>(localKey, []);
  const updated = [...existing, entry].slice(-100);
  writeLocalJSON(localKey, updated);

  if (!userId) {
    return entry;
  }

  const queueFallback = () => {
    enqueueSyncMutation({
      type: 'game_score',
      user_id: userId,
      game_type: gameType,
      score,
      speed,
      played_at: entry.played_at,
      queuedAt: Date.now(),
    });
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    queueFallback();
    return entry;
  }

  try {
    const { error } = await supabase.from('game_scores').insert({
      user_id: userId,
      game_type: gameType,
      score,
      speed,
      played_at: entry.played_at,
    });

    if (error) {
      queueFallback();
    }
  } catch {
    queueFallback();
  }

  return entry;
}

export function clearLocalGameScores(gameType: string, userId: string | null = null): void {
  try {
    localStorage.removeItem(getLocalScoresKey(gameType, userId));
  } catch {
    // ignore
  }
}
