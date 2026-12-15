import type { Question } from '@/types';

const DB_NAME = 'quantquest_offline_v1';
const STORE_NAME = 'kv';
const QUESTIONS_KEY = 'questions_snapshot_v1';

interface CachedQuestionsRecord {
  questions: Question[];
  updatedAt: number;
}

export interface OfflineQuestionsResult {
  questions: Question[];
  source: 'idb-cache' | 'bundled-snapshot';
  updatedAt: number | null;
}

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCachedQuestions(): Promise<CachedQuestionsRecord | null> {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(QUESTIONS_KEY);
      req.onsuccess = () => {
        const val = req.result as CachedQuestionsRecord | undefined;
        if (val && Array.isArray(val.questions) && val.questions.length > 0) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

export async function saveQuestionsToCache(questions: Question[]): Promise<void> {
  if (!Array.isArray(questions) || questions.length === 0) return;
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: CachedQuestionsRecord = {
        questions,
        updatedAt: Date.now(),
      };
      store.put(record, QUESTIONS_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function fetchBundledQuestionsSnapshot(): Promise<Question[]> {
  try {
    const resp = await fetch('./data/questions.json', { cache: 'default' });
    if (!resp.ok) return [];
    const data = (await resp.json()) as unknown;
    return Array.isArray(data) ? (data as Question[]) : [];
  } catch {
    return [];
  }
}

/**
 * Loads the full question bank offline-first:
 * 1) Cached Supabase snapshot in IndexedDB (if previously synced online)
 * 2) Bundled & Workbox-precached `./data/questions.json` (1,769 questions)
 */
export async function loadOfflineQuestionsSnapshot(): Promise<OfflineQuestionsResult | null> {
  const cached = await readCachedQuestions();
  if (cached && cached.questions.length > 0) {
    return {
      questions: cached.questions,
      source: 'idb-cache',
      updatedAt: cached.updatedAt,
    };
  }

  const bundled = await fetchBundledQuestionsSnapshot();
  if (bundled.length > 0) {
    return {
      questions: bundled,
      source: 'bundled-snapshot',
      updatedAt: null,
    };
  }

  return null;
}
