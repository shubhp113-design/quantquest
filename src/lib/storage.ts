import { supabase } from './supabase';
import type { GameScore } from '@/types';

const LOCAL_SCORES_PREFIX = 'qq_scores_v2_';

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
  if (!userId) {
    return readLocalJSON<GameScore[]>(`${LOCAL_SCORES_PREFIX}${gameType}`, []);
  }

  const { data, error } = await supabase
    .from('game_scores')
    .select('*')
    .eq('user_id', userId)
    .eq('game_type', gameType)
    .order('played_at', { ascending: true });

  if (error) {
    console.error(`Failed to load ${gameType} scores:`, error);
    return readLocalJSON<GameScore[]>(`${LOCAL_SCORES_PREFIX}${gameType}`, []);
  }

  return (data ?? []) as GameScore[];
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

  if (!userId) {
    const key = `${LOCAL_SCORES_PREFIX}${gameType}`;
    const existing = readLocalJSON<GameScore[]>(key, []);
    const updated = [...existing, entry].slice(-100);
    writeLocalJSON(key, updated);
    return entry;
  }

  const { error } = await supabase.from('game_scores').insert({
    user_id: userId,
    game_type: gameType,
    score,
    speed,
    played_at: entry.played_at,
  });

  if (error) {
    console.error(`Failed to save ${gameType} score:`, error);
  }

  return entry;
}

export function clearLocalGameScores(gameType: string): void {
  try {
    localStorage.removeItem(`${LOCAL_SCORES_PREFIX}${gameType}`);
  } catch {
    // ignore
  }
}
