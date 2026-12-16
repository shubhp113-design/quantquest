import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { readLocalJSON, writeLocalJSON } from '@/lib/storage';
import { loadOfflineQuestionsSnapshot, saveQuestionsToCache } from '@/lib/offlineCache';
import {
  enqueueSyncMutation,
  getLocalProgressKey,
  isOfflineOrNetworkError,
  readSyncQueue,
} from '@/lib/offlineSync';
import { useAuth } from '@/contexts/AuthContext';
import { useOffline } from '@/contexts/OfflineContext';
import { MathContent } from '@/components/MathContent';
import { Badge, Button, MetricTile, PageHeader, Panel } from '@/components/ui/Primitives';
import { cn } from '@/lib/cn';
import type { Question, QuestionProgressMap } from '@/types';

const ITEMS_PER_PAGE = 50;
const LOCAL_FLAGS_KEY = 'quantquest_flags';
const GEMINI_KEY_STORAGE = 'GEMINI_API_KEY';

type RandomMode = 'all' | 'new' | 'priority';
type StatusFilter = 'All' | 'solved' | 'revisit' | 'new' | 'flagged';
type DifficultyFilter = 'All' | 'Easy' | 'Medium' | 'Hard';
type SortColumn = 'status' | 'Topic' | 'Title' | 'Difficulty';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  isError?: boolean;
}

const FALLBACK_QUESTIONS: Question[] = [
  {
    Title: 'Expected Rolls Until All Six Faces Appear',
    Topic: 'Probability',
    Difficulty: 'Easy',
    Question:
      'You repeatedly roll a fair $6$-sided die. What is the expected number of rolls required until every face $\\{1, 2, 3, 4, 5, 6\\}$ has appeared at least once?',
    Solution:
      'This is the **Coupon Collector Problem** with $n = 6$. After $k$ distinct faces have been seen, the probability of rolling an unseen face is $p_k = \\frac{6 - k}{6}$, so the waiting time $T_k$ is geometric with mean $\\frac{6}{6 - k}$.\n\nBy linearity of expectation:\n$$E[T] = \\sum_{k=0}^{5} \\frac{6}{6 - k} = 6 \\left(1 + \\frac{1}{2} + \\frac{1}{3} + \\frac{1}{4} + \\frac{1}{5} + \\frac{1}{6}\\right) = 6 \\cdot \\frac{49}{20} = 14.7.$$',
  },
  {
    Title: 'Fair Die Optimal Stopping (Up to 3 Rolls)',
    Topic: 'Expected Value',
    Difficulty: 'Medium',
    Question:
      'You are offered a game with a fair $6$-sided die. You may roll up to $3$ times. After each roll, you can either stop and receive a dollar payout equal to the face shown, or forfeit that roll and roll again. What is the fair value of this game?',
    Solution:
      'Solve by **backward induction**.\n\n- **1 roll remaining:** Expected payoff is $V_1 = E[X] = 3.5$.\n- **2 rolls remaining:** Stop on the first roll if $X > 3.5$ (i.e., $4, 5, 6$), otherwise continue for $V_1 = 3.5$:\n$$V_2 = \\frac{1}{6}(4 + 5 + 6) + \\frac{3}{6}(3.5) = 2.5 + 1.75 = 4.25.$$\n- **3 rolls remaining:** Stop on the first roll if $X > 4.25$ (i.e., $5, 6$), otherwise continue for $V_2 = 4.25$:\n$$V_3 = \\frac{1}{6}(5 + 6) + \\frac{4}{6}(4.25) = \\frac{11}{6} + \\frac{17}{6} = \\frac{28}{6} = \\frac{14}{3} \\approx \\$4.67.$$',
  },
  {
    Title: 'Two Envelopes & Order Statistic Edge',
    Topic: 'Brainteasers',
    Difficulty: 'Medium',
    Question:
      'Two independent random numbers $X, Y \\sim \\text{Uniform}(0, 1)$ are written on hidden slips. You inspect $X$ and must guess whether $X > Y$ or $X < Y$. What is your maximum probability of guessing correctly?',
    Solution:
      'Since $X$ is observed, the optimal strategy is to guess $X > Y$ whenever $X \\ge \\frac{1}{2}$ and $X < Y$ whenever $X < \\frac{1}{2}$.\n\nConditioning on $X = x$:\n- If $x \\ge \\frac{1}{2}$, $P(Y < x) = x$.\n- If $x < \\frac{1}{2}$, $P(Y > x) = 1 - x$.\n\nIntegrating over $x \\in [0, 1]$:\n$$P(\\text{correct}) = \\int_0^{1/2} (1 - x)\\,dx + \\int_{1/2}^{1} x\\,dx = \\frac{3}{8} + \\frac{3}{8} = \\frac{3}{4}.$$',
  },
  {
    Title: 'First Passage Probability of Asymmetric Random Walk',
    Topic: 'Stochastic Processes',
    Difficulty: 'Hard',
    Question:
      'A particle starts at $0$ on the integers. At each step it moves $+1$ with probability $p = \\frac{2}{3}$ and $-1$ with probability $q = \\frac{1}{3}$. What is the probability it ever reaches $-1$?',
    Solution:
      'Let $h$ be the probability of ever hitting $-1$ starting from $0$. By spatial homogeneity, the probability of hitting $-2$ from $0$ is $h^2$. Conditioning on the first step:\n$$h = q \\cdot 1 + p \\cdot h^2 \\implies \\frac{2}{3}h^2 - h + \\frac{1}{3} = 0.$$\nFactoring gives $(2h - 1)(h - 1) = 0$, so $h \\in \\{\\frac{1}{2}, 1\\}$. Because the drift is strictly positive ($p > q$), the walk drifts to $+\\infty$ almost surely, so $h < 1$. Therefore $h = \\frac{q}{p} = \\frac{1}{2}$.',
  },
  {
    Title: 'Black-Scholes At-The-Money Call Approximation',
    Topic: 'Options & Derivatives',
    Difficulty: 'Easy',
    Question:
      'Under Black-Scholes with zero interest rate ($r = 0$) and spot $S = K$, derive the classic first-order approximation for the price of an ATM European call option with volatility $\\sigma$ and time to expiry $T$.',
    Solution:
      'With $S = K$ and $r = 0$, we have $d_1 = \\frac{1}{2}\\sigma\\sqrt{T}$ and $d_2 = -\\frac{1}{2}\\sigma\\sqrt{T}$. Using symmetry $N(-x) = 1 - N(x)$:\n$$C = S\\left[N\\left(\\frac{\\sigma\\sqrt{T}}{2}\\right) - N\\left(-\\frac{\\sigma\\sqrt{T}}{2}\\right)\\right] = S\\left[2N\\left(\\frac{\\sigma\\sqrt{T}}{2}\\right) - 1\\right].$$\nTaylor-expanding $N(x) \\approx \\frac{1}{2} + \\frac{x}{\\sqrt{2\\pi}}$ around $0$ yields:\n$$C \\approx S \\cdot \\frac{\\sigma\\sqrt{T}}{\\sqrt{2\\pi}} \\approx 0.4\\, S\\sigma\\sqrt{T}.$$',
  },
  {
    Title: 'Expected Number of Local Maxima in a Permutation',
    Topic: 'Combinatorics',
    Difficulty: 'Medium',
    Question:
      'A permutation of $\\{1, 2, \\dots, n\\}$ ($n \\ge 2$) is chosen uniformly at random. An element is a *local maximum* if it is greater than all of its immediate neighbors. Find the expected number of local maxima.',
    Solution:
      'Define indicator variables $I_k = 1$ if position $k$ is a local maximum.\n\n- **Endpoints ($k = 1$ or $k = n$):** Each has $1$ neighbor, so $P(I_1 = 1) = P(I_n = 1) = \\frac{1}{2}$.\n- **Interior positions ($2 \\le k \\le n - 1$):** Each has $2$ neighbors; by symmetry among the $3$ values, the middle element is largest with probability $\\frac{1}{3}$.\n\nBy linearity of expectation:\n$$E\\left[\\sum_{k=1}^{n} I_k\\right] = 2 \\cdot \\frac{1}{2} + (n - 2)\\cdot \\frac{1}{3} = 1 + \\frac{n - 2}{3} = \\frac{n + 1}{3}.$$',
  },
];

async function callGemini(apiKey: string, prompt: string): Promise<string> {
  const models = ['gemini-3-flash-preview', 'gemini-2.5-flash'];
  let lastError = 'Gemini request failed.';

  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

    const data = (await res.json()) as {
      error?: { message?: string; code?: number };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    if (data.error) {
      lastError = data.error.message || `API Error (${res.status})`;
      // Retry with fallback model if the preview model is unavailable
      if (res.status === 404 && model !== models[models.length - 1]) {
        continue;
      }
      throw new Error(lastError);
    }

    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!reply) {
      throw new Error('Empty response received from Gemini.');
    }
    return reply;
  }

  throw new Error(lastError);
}

function getStatusOf(progress: QuestionProgressMap, title: string): 'solved' | 'revisit' | 'new' {
  const entry = progress[title];
  if (!entry) return 'new';
  if (entry.solved) return 'solved';
  if (entry.revisit) return 'revisit';
  return 'new';
}

function difficultyTone(diff: string): 'emerald' | 'amber' | 'rose' | 'neutral' {
  if (diff === 'Easy') return 'emerald';
  if (diff === 'Medium') return 'amber';
  if (diff === 'Hard') return 'rose';
  return 'neutral';
}

export function QuestionBankPage() {
  const { user, isGuest } = useAuth();
  const { isOnline, pendingSyncCount } = useOffline();

  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [usingFallback, setUsingFallback] = useState(false);
  const [bankSource, setBankSource] = useState<'cloud' | 'idb-cache' | 'bundled-snapshot' | 'fallback'>(
    'bundled-snapshot'
  );
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [progress, setProgress] = useState<QuestionProgressMap>({});
  const [flags, setFlags] = useState<Set<string>>(() => {
    const saved = readLocalJSON<string[]>(LOCAL_FLAGS_KEY, []);
    return new Set(Array.isArray(saved) ? saved : []);
  });

  // Filters & table state
  const [search, setSearch] = useState('');
  const [topicFilter, setTopicFilter] = useState('All');
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [sortCol, setSortCol] = useState<SortColumn>('Topic');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [randomMode, setRandomMode] = useState<RandomMode>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [topicsExpandedMobile, setTopicsExpandedMobile] = useState(false);

  // Detail modal state
  const [activeQuestion, setActiveQuestion] = useState<Question | null>(null);
  const [solutionVisible, setSolutionVisible] = useState(false);

  // AI Tutor state
  const [aiOpen, setAiOpen] = useState(false);
  const [geminiKey, setGeminiKey] = useState<string>(
    () => localStorage.getItem(GEMINI_KEY_STORAGE) || ''
  );
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Source Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [rawQuestion, setRawQuestion] = useState('');
  const [rawSolution, setRawSolution] = useState('');
  const [savingSource, setSavingSource] = useState(false);
  const [saveSourceStatus, setSaveSourceStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [saveSourceError, setSaveSourceError] = useState<string | null>(null);
  const [autoFixing, setAutoFixing] = useState(false);
  const [autoFixNotice, setAutoFixNotice] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    setUsingFallback(false);

    const progKey = getLocalProgressKey(user?.id ?? null);
    const localProgress = readLocalJSON<QuestionProgressMap>(progKey, {});
    setProgress(localProgress);

    // 1. Offline-first instant load from IndexedDB cache or Workbox-precached bundled snapshot (1,769 questions)
    let hasOfflineBank = false;
    const offlineSnap = await loadOfflineQuestionsSnapshot();
    if (offlineSnap && offlineSnap.questions.length > 0) {
      setQuestions(offlineSnap.questions);
      setBankSource(offlineSnap.source);
      hasOfflineBank = true;
      setLoading(false);
    }

    // 2. If offline, we're already done with the full local question bank + local progress
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (!hasOfflineBank) {
        setQuestions(FALLBACK_QUESTIONS);
        setBankSource('fallback');
        setUsingFallback(true);
        setFetchError('Offline snapshot unavailable.');
      }
      setLoading(false);
      return;
    }

    // 3. Online background refresh from Supabase (updates IndexedDB cache for future offline use)
    try {
      const { data, error } = await supabase
        .from('questions')
        .select('Title, Topic, Difficulty, Question, Solution')
        .range(0, 2999);

      if (!error && data && data.length > 0) {
        const liveQuestions = data as Question[];
        setQuestions(liveQuestions);
        setBankSource('cloud');
        setUsingFallback(false);
        void saveQuestionsToCache(liveQuestions);
      } else if (!hasOfflineBank) {
        setQuestions(FALLBACK_QUESTIONS);
        setBankSource('fallback');
        setUsingFallback(true);
        setFetchError(
          error
            ? error.message
            : 'No rows returned from Supabase questions table.'
        );
      }
    } catch (err) {
      if (!hasOfflineBank) {
        setQuestions(FALLBACK_QUESTIONS);
        setBankSource('fallback');
        setUsingFallback(true);
        setFetchError(err instanceof Error ? err.message : 'Unable to reach Supabase.');
      }
    }

    // 4. Refresh cloud user progress when signed in (preserving any queued offline changes)
    if (user) {
      try {
        const { data: progRows, error: progErr } = await supabase
          .from('question_progress')
          .select('question_title, is_solved, is_revisit')
          .eq('user_id', user.id);

        if (!progErr && progRows) {
          const map: QuestionProgressMap = {};
          for (const row of progRows) {
            if (row.question_title) {
              map[row.question_title] = {
                solved: Boolean(row.is_solved),
                revisit: Boolean(row.is_revisit),
              };
            }
          }
          // Overlay any locally queued mutations that haven't synced yet
          const queued = readSyncQueue().filter(
            (m) => m.type === 'question_progress' && m.user_id === user.id
          );
          for (const q of queued) {
            if (q.type !== 'question_progress') continue;
            if (!q.is_solved && !q.is_revisit) {
              delete map[q.question_title];
            } else {
              map[q.question_title] = { solved: q.is_solved, revisit: q.is_revisit };
            }
          }
          setProgress(map);
          writeLocalJSON(progKey, map);
        }
      } catch {
        // Keep localProgress already loaded above
      }
    }

    setLoading(false);
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Derived topics list
  const topics = useMemo(() => {
    const set = new Set<string>();
    for (const q of questions) {
      if (q.Topic) set.add(q.Topic);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [questions]);

  // Topic mastery stats
  const topicStats = useMemo(() => {
    const map: Record<string, { total: number; solved: number; revisit: number }> = {};
    for (const t of topics) {
      map[t] = { total: 0, solved: 0, revisit: 0 };
    }
    for (const q of questions) {
      const bucket = map[q.Topic] ?? (map[q.Topic] = { total: 0, solved: 0, revisit: 0 });
      bucket.total += 1;
      const st = getStatusOf(progress, q.Title);
      if (st === 'solved') bucket.solved += 1;
      else if (st === 'revisit') bucket.revisit += 1;
    }
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [questions, topics, progress]);

  // Global KPI stats
  const globalStats = useMemo(() => {
    let solved = 0;
    let revisit = 0;
    let flagged = 0;
    for (const q of questions) {
      const st = getStatusOf(progress, q.Title);
      if (st === 'solved') solved += 1;
      else if (st === 'revisit') revisit += 1;
      if (flags.has(q.Title)) flagged += 1;
    }
    const pct = questions.length > 0 ? Math.round((solved / questions.length) * 100) : 0;
    return { total: questions.length, solved, revisit, flagged, pct };
  }, [questions, progress, flags]);

  // Filtered and sorted questions
  const filteredQuestions = useMemo(() => {
    const qSearch = search.trim().toLowerCase();
    const list = questions.filter((q) => {
      if (statusFilter === 'flagged' && !flags.has(q.Title)) return false;
      if (
        qSearch &&
        !q.Title.toLowerCase().includes(qSearch) &&
        !q.Topic.toLowerCase().includes(qSearch)
      ) {
        return false;
      }
      if (topicFilter !== 'All' && q.Topic !== topicFilter) return false;
      if (difficultyFilter !== 'All' && q.Difficulty !== difficultyFilter) return false;
      if (
        statusFilter !== 'All' &&
        statusFilter !== 'flagged' &&
        getStatusOf(progress, q.Title) !== statusFilter
      ) {
        return false;
      }
      return true;
    });

    const statusPriority: Record<'revisit' | 'new' | 'solved', number> = {
      revisit: 0,
      new: 1,
      solved: 2,
    };
    const diffPriority: Record<string, number> = { Easy: 1, Medium: 2, Hard: 3 };

    return [...list].sort((a, b) => {
      let valA: string | number;
      let valB: string | number;

      if (sortCol === 'status') {
        valA = statusPriority[getStatusOf(progress, a.Title)];
        valB = statusPriority[getStatusOf(progress, b.Title)];
      } else if (sortCol === 'Difficulty') {
        valA = diffPriority[a.Difficulty] ?? 99;
        valB = diffPriority[b.Difficulty] ?? 99;
      } else {
        valA = (a[sortCol] || '').toLowerCase();
        valB = (b[sortCol] || '').toLowerCase();
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [questions, search, topicFilter, difficultyFilter, statusFilter, flags, progress, sortCol, sortAsc]);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [search, topicFilter, difficultyFilter, statusFilter, sortCol, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageData = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredQuestions.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredQuestions, safePage]);

  // Open detail helper
  const openDetail = useCallback((q: Question) => {
    setActiveQuestion(q);
    setSolutionVisible(false);
    setAiOpen(false);
    setChatHistory([]);
    setAiInput('');
    setEditorOpen(false);
    setRawQuestion(q.Question || '');
    setRawSolution(q.Solution || '');
    setSaveSourceStatus('idle');
    setSaveSourceError(null);
    setAutoFixNotice(null);
  }, []);

  const activeIndex = useMemo(() => {
    if (!activeQuestion) return -1;
    return filteredQuestions.findIndex((q) => q.Title === activeQuestion.Title);
  }, [activeQuestion, filteredQuestions]);

  const navigateQuestion = useCallback(
    (offset: number) => {
      if (activeIndex < 0) return;
      const nextIdx = activeIndex + offset;
      if (nextIdx >= 0 && nextIdx < filteredQuestions.length) {
        openDetail(filteredQuestions[nextIdx]);
      }
    },
    [activeIndex, filteredQuestions, openDetail]
  );

  // Keyboard navigation in detail view
  useEffect(() => {
    if (!activeQuestion) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (apiKeyModalOpen) {
        if (e.key === 'Escape') {
          setApiKeyModalOpen(false);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateQuestion(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateQuestion(1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setActiveQuestion(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeQuestion, apiKeyModalOpen, navigateQuestion]);

  // Scroll AI chat to bottom when messages arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, aiLoading]);

  // Progress & Flag handlers
  const handleProgressToggle = async (title: string, field: 'solved' | 'revisit') => {
    const current = progress[title] ?? { solved: false, revisit: false };
    const nextEntry = {
      ...current,
      [field]: !current[field],
    };

    const nextMap: QuestionProgressMap = { ...progress };
    if (!nextEntry.solved && !nextEntry.revisit) {
      delete nextMap[title];
    } else {
      nextMap[title] = nextEntry;
    }

    setProgress(nextMap);
    // Always persist locally first so offline reloads keep every change
    writeLocalJSON(getLocalProgressKey(user?.id ?? null), nextMap);

    if (!user) {
      return;
    }

    const queueProgress = () => {
      enqueueSyncMutation({
        type: 'question_progress',
        user_id: user.id,
        question_title: title,
        is_solved: nextEntry.solved,
        is_revisit: nextEntry.revisit,
        queuedAt: Date.now(),
      });
    };

    if (!isOnline) {
      queueProgress();
      return;
    }

    try {
      const { error } = await supabase.from('question_progress').upsert(
        {
          user_id: user.id,
          question_title: title,
          is_solved: nextEntry.solved,
          is_revisit: nextEntry.revisit,
        },
        { onConflict: 'user_id, question_title' }
      );

      if (error) {
        queueProgress();
        showNotice(
          isOfflineOrNetworkError(error)
            ? 'Saved locally — will sync when back online.'
            : `Queued locally (sync retry): ${error.message}`
        );
      }
    } catch {
      queueProgress();
      showNotice('Saved locally — will sync when back online.');
    }
  };

  const handleFlagToggle = (title: string) => {
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      writeLocalJSON(LOCAL_FLAGS_KEY, Array.from(next));
      return next;
    });
  };

  const handleSort = (column: SortColumn) => {
    if (sortCol === column) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(column);
      setSortAsc(true);
    }
  };

  const pickRandom = () => {
    let pool = questions;
    if (randomMode === 'new') {
      pool = questions.filter((q) => getStatusOf(progress, q.Title) === 'new');
    } else if (randomMode === 'priority') {
      pool = questions.filter((q) => {
        const st = getStatusOf(progress, q.Title);
        return st === 'new' || st === 'revisit';
      });
    }

    if (pool.length === 0) {
      showNotice('No questions match the selected randomizer filter.');
      return;
    }

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    openDetail(chosen);
  };

  // API key modal handlers
  const openApiKeyModal = () => {
    setApiKeyDraft(geminiKey);
    setApiKeyModalOpen(true);
  };

  const saveApiKey = () => {
    const trimmed = apiKeyDraft.trim();
    setGeminiKey(trimmed);
    if (trimmed) {
      localStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
      showNotice('Gemini API key saved locally.');
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
      showNotice('Gemini API key cleared.');
    }
    setApiKeyModalOpen(false);
  };

  // Gemini AI Tutor send
  const handleSendAI = async () => {
    if (!activeQuestion || aiLoading) return;
    const text = aiInput.trim();
    if (!text) return;

    if (!isOnline) {
      showNotice('AI Tutor requires an internet connection.');
      return;
    }

    if (!geminiKey) {
      openApiKeyModal();
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setAiInput('');
    setAiLoading(true);

    try {
      const prompt = `You are a helpful Quantitative Finance Tutor.
User is looking at this question: "${activeQuestion.Question}".
The known solution is: "${activeQuestion.Solution}".
Answer the user's question based on this context. Keep it concise and rigorous. Use LaTeX $...$ for inline math and $$...$$ for display math.

User: ${text}`;

      const reply = await callGemini(geminiKey, prompt);
      setChatHistory((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'ai', text: reply },
      ]);
    } catch (err) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'ai',
          text: err instanceof Error ? err.message : 'Connection error.',
          isError: true,
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  // Source Editor handlers
  const handleToggleEditor = () => {
    if (!editorOpen && activeQuestion) {
      setRawQuestion(activeQuestion.Question || '');
      setRawSolution(activeQuestion.Solution || '');
      setSaveSourceStatus('idle');
      setSaveSourceError(null);
      setAutoFixNotice(null);
    }
    setEditorOpen((prev) => !prev);
  };

  const handleAutoFixFormat = async () => {
    if (!isOnline) {
      setSaveSourceError('AI Auto-Fix requires an internet connection.');
      return;
    }
    if (!geminiKey) {
      openApiKeyModal();
      return;
    }
    if (autoFixing) return;

    setAutoFixing(true);
    setAutoFixNotice(null);
    setSaveSourceError(null);

    const prompt = `You are a LaTeX and Markdown formatter for a Quantitative Finance question bank.

Task:
1. Fix any broken LaTeX formatting in the text below.
2. Ensure inline math uses single $...$ and block math uses $$...$$.
3. IMPORTANT: escape or avoid ambiguous literal dollar signs (currency) where possible.
4. Fix standard markdown issues (bolding, lists).
5. Do NOT change the mathematical meaning or values.

Input Question:
${rawQuestion}

Input Solution:
${rawSolution}

Return ONLY a valid JSON object with no markdown formatting (no \`\`\`json block) in this format:
{ "Question": "fixed question text", "Solution": "fixed solution text" }`;

    try {
      let reply = await callGemini(geminiKey, prompt);
      reply = reply.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(reply) as { Question?: string; Solution?: string };

      if (typeof parsed.Question === 'string') setRawQuestion(parsed.Question);
      if (typeof parsed.Solution === 'string') setRawSolution(parsed.Solution);

      setAutoFixNotice(
        'AI Auto-Fix complete. Live preview updated below — review changes before saving.'
      );
    } catch (err) {
      setSaveSourceError(
        `AI Auto-Fix failed: ${err instanceof Error ? err.message : 'Invalid JSON response'}`
      );
    } finally {
      setAutoFixing(false);
    }
  };

  const handleSaveSource = async () => {
    if (!activeQuestion || !user || usingFallback || savingSource || !isOnline) return;

    setSavingSource(true);
    setSaveSourceStatus('idle');
    setSaveSourceError(null);

    const { error } = await supabase
      .from('questions')
      .update({ Question: rawQuestion, Solution: rawSolution })
      .eq('Title', activeQuestion.Title);

    if (error) {
      setSaveSourceStatus('error');
      setSaveSourceError(error.message);
    } else {
      const updatedQ: Question = {
        ...activeQuestion,
        Question: rawQuestion,
        Solution: rawSolution,
      };
      setActiveQuestion(updatedQ);
      setQuestions((prev) => {
        const nextList = prev.map((q) => (q.Title === updatedQ.Title ? updatedQ : q));
        void saveQuestionsToCache(nextList);
        return nextList;
      });
      setSaveSourceStatus('saved');
      window.setTimeout(() => setSaveSourceStatus('idle'), 2500);
    }

    setSavingSource(false);
  };

  const handleCopyJson = async () => {
    if (!activeQuestion) return;
    const payload = {
      ...activeQuestion,
      Question: rawQuestion,
      Solution: rawSolution,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      showNotice('Clipboard write blocked by browser.');
    }
  };

  // Pagination page list
  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, safePage + 2);
    if (start > 1) pages.push(1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < totalPages) pages.push(totalPages);
    return Array.from(new Set(pages));
  }, [safePage, totalPages]);

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) return <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />;
    return sortAsc ? (
      <ArrowUp className="w-3.5 h-3.5 text-[var(--accent)]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[var(--accent)]" />
    );
  };

  // Displayed question/solution in modal (live-previews editor drafts when editor is open)
  const displayedQuestionText = editorOpen ? rawQuestion : activeQuestion?.Question ?? '';
  const displayedSolutionText = editorOpen ? rawSolution : activeQuestion?.Solution ?? '';

  const bankBadge = !isOnline
    ? pendingSyncCount > 0
      ? `Offline · ${pendingSyncCount} queued`
      : `Offline bank (${questions.length.toLocaleString()})`
    : user
      ? bankSource === 'cloud'
        ? 'Cloud sync active'
        : 'Offline cache · Syncing'
      : isGuest
        ? 'Local offline mode'
        : 'Offline bank';

  return (
    <div>
      <PageHeader
        title="Question"
        accentWord="Bank"
        accentColor="text-[var(--tone-violet)]"
        subtitle="Curated quant interview problems with KaTeX rendering, offline mastery tracking, and Gemini AI Tutor."
        badge={bankBadge}
        badgeTone={isOnline && user ? 'emerald' : 'amber'}
        backTo="/"
        backLabel="Overview"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={openApiKeyModal}
              className="min-h-[44px]"
              title="Configure Gemini API Key"
            >
              <KeyRound className="w-4 h-4 text-[var(--tone-sky)]" />
              <span>{geminiKey ? 'API Key Set' : 'API Key'}</span>
            </Button>

            <div className="flex items-center gap-1 rounded-xl glass-pill p-1 border border-[var(--border-subtle)] min-h-[44px] max-w-full">
              <select
                value={randomMode}
                onChange={(e) => setRandomMode(e.target.value as RandomMode)}
                aria-label="Randomizer mode"
                className="min-w-0 bg-transparent text-[var(--text-primary)] text-base sm:text-xs font-medium px-2.5 py-1.5 min-h-[36px] focus:outline-none cursor-pointer"
              >
                <option value="all" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Any Question
                </option>
                <option value="new" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Unsolved Only
                </option>
                <option value="priority" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Unsolved + Revisit
                </option>
              </select>
              <Button
                type="button"
                size="sm"
                onClick={pickRandom}
                disabled={questions.length === 0}
                className="min-h-[36px] px-3.5"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Pick</span>
              </Button>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void loadData()}
              disabled={loading}
              className="min-h-[44px]"
            >
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {/* Fallback / Offline Banner */}
      {usingFallback && (
        <div className="mb-5 rounded-2xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <WifiOff className="w-4 h-4 text-[var(--tone-amber)] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Supabase Question Bank unavailable — showing {FALLBACK_QUESTIONS.length} built-in sample problems
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 font-mono">
                {fetchError || 'Check network connectivity or database policies.'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="min-h-[44px] shrink-0"
            onClick={() => void loadData()}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Sync
          </Button>
        </div>
      )}

      {/* Transient Notice Banner */}
      {notice && (
        <div className="mb-5 rounded-2xl bg-[var(--tone-sky-soft)] border border-[var(--tone-sky-border)] px-4 py-3 flex items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--tone-sky)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <MetricTile
          label="Bank Volume"
          value={globalStats.total}
          sublabel={`${filteredQuestions.length} shown`}
          tone="default"
        />
        <MetricTile
          label="Solved"
          value={globalStats.solved}
          sublabel={`${globalStats.pct}% mastery`}
          tone="emerald"
        />
        <MetricTile
          label="Revisit Queue"
          value={globalStats.revisit}
          sublabel="priority"
          tone="amber"
        />
        <MetricTile
          label="Local Flags"
          value={globalStats.flagged}
          sublabel="bookmarked"
          tone="rose"
        />
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Topic Mastery Sidebar (collapsible on < lg, collapsed by default on mobile) */}
        <div className="lg:col-span-3 lg:sticky lg:top-6">
          <Panel accent="violet" className="p-4 lg:p-5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTopicsExpandedMobile((prev) => !prev)}
                aria-expanded={topicsExpandedMobile}
                className="lg:hidden flex-1 min-h-[44px] flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <span className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2 min-w-0">
                  <Layers className="w-4 h-4 text-[var(--tone-violet)] shrink-0" />
                  <span>Topic Mastery</span>
                  {topicFilter !== 'All' && (
                    <Badge tone="violet" className="truncate max-w-[140px]">
                      {topicFilter}
                    </Badge>
                  )}
                </span>
                <span className="text-[var(--text-muted)] shrink-0">
                  {topicsExpandedMobile ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              <h2 className="hidden lg:flex text-sm font-semibold text-[var(--text-primary)] items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--tone-violet)]" />
                Topic Mastery
              </h2>

              {topicFilter !== 'All' && (
                <button
                  type="button"
                  onClick={() => setTopicFilter('All')}
                  className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[var(--tone-violet)] hover:bg-[var(--tone-violet-soft)] transition-colors cursor-pointer shrink-0"
                >
                  Clear
                </button>
              )}
            </div>

            <div
              className={cn(
                topicsExpandedMobile
                  ? 'mt-3 pt-3 border-t border-[var(--border-subtle)]'
                  : 'hidden lg:block lg:mt-4 lg:pt-3 lg:border-t lg:border-[var(--border-subtle)]'
              )}
            >
              {loading ? (
                <div className="space-y-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="animate-pulse space-y-2">
                      <div className="h-3 w-2/3 rounded bg-[var(--bg-inset)]" />
                      <div className="h-1.5 w-full rounded bg-[var(--bg-inset)]" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2 max-h-[55vh] lg:max-h-[65vh] overflow-y-auto pr-1">
                  {topicStats.map(([topic, stat]) => {
                    const solvedPct = stat.total > 0 ? (stat.solved / stat.total) * 100 : 0;
                    const revisitPct = stat.total > 0 ? (stat.revisit / stat.total) * 100 : 0;
                    const isSelected = topicFilter === topic;

                    return (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => {
                          setTopicFilter((prev) => (prev === topic ? 'All' : topic));
                          setTopicsExpandedMobile(false);
                        }}
                        className={cn(
                          'w-full text-left rounded-xl p-2.5 min-h-[44px] transition-all cursor-pointer border',
                          isSelected
                            ? 'bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)]'
                            : 'bg-transparent border-transparent hover:bg-[var(--bg-surface-hover)]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span
                            className={cn(
                              'text-xs font-semibold truncate',
                              isSelected ? 'text-[var(--tone-violet)]' : 'text-[var(--text-primary)]'
                            )}
                          >
                            {topic}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                            {stat.solved}/{stat.total}
                          </span>
                        </div>
                        <div className="flex h-1.5 w-full rounded-full overflow-hidden bg-[var(--bg-inset)] mb-1.5">
                          <div
                            className="bg-[var(--tone-emerald)] transition-all duration-300"
                            style={{ width: `${solvedPct}%` }}
                          />
                          <div
                            className="bg-[var(--tone-amber)] transition-all duration-300"
                            style={{ width: `${revisitPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
                          <span>
                            <span className="text-[var(--tone-emerald)]">{stat.solved}</span> solved
                          </span>
                          <span>
                            <span className="text-[var(--tone-amber)]">{stat.revisit}</span> revisit
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Filter Bar + Questions List/Table */}
        <div className="lg:col-span-9 space-y-4">
          {/* Controls */}
          <div className="flex flex-col xl:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search problem titles or topics..."
                className="glass-input w-full rounded-xl pl-10 pr-11 py-2.5 min-h-[44px] text-base sm:text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                aria-label="Filter by topic"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-medium cursor-pointer"
              >
                <option value="All" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  All Topics
                </option>
                {topics.map((t) => (
                  <option key={t} value={t} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value as DifficultyFilter)}
                aria-label="Filter by difficulty"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-medium cursor-pointer"
              >
                <option value="All" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  All Difficulty
                </option>
                <option value="Easy" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Easy
                </option>
                <option value="Medium" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Medium
                </option>
                <option value="Hard" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Hard
                </option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                aria-label="Filter by status"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-medium cursor-pointer"
              >
                <option value="All" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  All Status
                </option>
                <option value="solved" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Solved
                </option>
                <option value="revisit" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Revisit
                </option>
                <option value="new" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Unsolved
                </option>
                <option value="flagged" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  Flagged
                </option>
              </select>
            </div>
          </div>

          {loading ? (
            <Panel padded={false}>
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
                <Loader2 className="w-7 h-7 text-[var(--accent)] animate-spin" />
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Loading question bank...
                </span>
              </div>
            </Panel>
          ) : (
            <>
              {/* Mobile Card List (< md) */}
              <div className="md:hidden space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <select
                      value={sortCol}
                      onChange={(e) => setSortCol(e.target.value as SortColumn)}
                      aria-label="Sort problems by"
                      className="glass-input flex-1 min-w-0 rounded-xl px-3 py-2 min-h-[44px] text-base font-medium cursor-pointer"
                    >
                      <option value="Topic" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                        Sort: Topic
                      </option>
                      <option value="Title" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                        Sort: Title
                      </option>
                      <option value="Difficulty" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                        Sort: Difficulty
                      </option>
                      <option value="status" className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                        Sort: Status
                      </option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSortAsc((prev) => !prev)}
                      aria-label={sortAsc ? 'Sort descending' : 'Sort ascending'}
                      className="glass-pill min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      {sortAsc ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {pageData.length === 0 ? (
                  <div className="glass-surface rounded-2xl py-12 px-4 text-center text-sm text-[var(--text-muted)]">
                    No questions match your current filters.
                  </div>
                ) : (
                  pageData.map((q) => {
                    const st = getStatusOf(progress, q.Title);
                    const isFlagged = flags.has(q.Title);

                    return (
                      <button
                        key={q.Title}
                        type="button"
                        onClick={() => openDetail(q)}
                        className="w-full text-left glass-surface rounded-2xl p-4 hover:bg-[var(--bg-surface-hover)] active:scale-[0.99] transition-all cursor-pointer flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                'w-2.5 h-2.5 rounded-full shrink-0',
                                st === 'solved' && 'bg-[var(--tone-emerald)]',
                                st === 'revisit' && 'bg-[var(--tone-amber)]',
                                st === 'new' && 'bg-[var(--border-strong)]'
                              )}
                              title={st}
                            />
                            <span className="text-xs font-medium text-[var(--text-muted)] truncate">
                              {q.Topic}
                            </span>
                            {isFlagged && (
                              <Bookmark className="w-3.5 h-3.5 text-[var(--tone-rose)] fill-current shrink-0" />
                            )}
                          </div>
                          <Badge tone={difficultyTone(q.Difficulty)} className="shrink-0">
                            {q.Difficulty}
                          </Badge>
                        </div>
                        <div className="text-[15px] font-medium text-[var(--text-primary)] leading-snug">
                          {q.Title}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Desktop Table (md+) */}
              <Panel padded={false} className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-inset)] border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
                        <th className="py-3.5 px-4 w-20 text-center">
                          <button
                            type="button"
                            onClick={() => handleSort('status')}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                          >
                            Status
                            {renderSortIcon('status')}
                          </button>
                        </th>
                        <th className="py-3.5 px-4 w-48">
                          <button
                            type="button"
                            onClick={() => handleSort('Topic')}
                            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                          >
                            Topic
                            {renderSortIcon('Topic')}
                          </button>
                        </th>
                        <th className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => handleSort('Title')}
                            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                          >
                            Problem
                            {renderSortIcon('Title')}
                          </button>
                        </th>
                        <th className="py-3.5 px-4 w-32 text-right">
                          <button
                            type="button"
                            onClick={() => handleSort('Difficulty')}
                            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer ml-auto transition-colors"
                          >
                            Difficulty
                            {renderSortIcon('Difficulty')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
                      {pageData.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="py-16 text-center text-sm text-[var(--text-muted)]"
                          >
                            No questions match your current filters.
                          </td>
                        </tr>
                      ) : (
                        pageData.map((q) => {
                          const st = getStatusOf(progress, q.Title);
                          const isFlagged = flags.has(q.Title);

                          return (
                            <tr
                              key={q.Title}
                              onClick={() => openDetail(q)}
                              className="group cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                            >
                              <td className="py-3.5 px-4 text-center">
                                <div className="flex flex-col items-center justify-center gap-1">
                                  <span
                                    className={cn(
                                      'w-2.5 h-2.5 rounded-full',
                                      st === 'solved' && 'bg-[var(--tone-emerald)]',
                                      st === 'revisit' && 'bg-[var(--tone-amber)]',
                                      st === 'new' && 'bg-[var(--border-strong)]'
                                    )}
                                    title={st}
                                  />
                                  {isFlagged && (
                                    <Bookmark className="w-3 h-3 text-[var(--tone-rose)] fill-current" />
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="text-xs font-medium text-[var(--text-muted)]">
                                  {q.Topic}
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                  {q.Title}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <Badge tone={difficultyTone(q.Difficulty)}>{q.Difficulty}</Badge>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Panel>

              {/* Pagination Bar */}
              <div className="glass-surface rounded-2xl px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  Showing{' '}
                  <span className="text-[var(--text-primary)] font-medium">
                    {filteredQuestions.length === 0 ? 0 : (safePage - 1) * ITEMS_PER_PAGE + 1}
                  </span>
                  –
                  <span className="text-[var(--text-primary)] font-medium">
                    {Math.min(safePage * ITEMS_PER_PAGE, filteredQuestions.length)}
                  </span>{' '}
                  of{' '}
                  <span className="text-[var(--text-primary)] font-medium">
                    {filteredQuestions.length}
                  </span>
                </span>

                {totalPages > 1 && (
                  <nav className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-medium glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      Prev
                    </button>
                    {pageNumbers.map((num, idx) => {
                      const prevNum = pageNumbers[idx - 1];
                      const showGap = prevNum !== undefined && num - prevNum > 1;
                      return (
                        <div key={num} className="flex items-center gap-1.5">
                          {showGap && (
                            <span className="px-1 text-xs font-mono text-[var(--text-muted)]">…</span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPage(num);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className={cn(
                              'min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-mono font-medium border transition-colors cursor-pointer',
                              num === safePage
                                ? 'bg-[var(--accent)] border-[var(--accent-border)] text-[var(--accent-fg)] shadow-sm'
                                : 'glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                            )}
                          >
                            {num}
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => {
                        setPage((p) => Math.min(totalPages, p + 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-medium glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      Next
                    </button>
                  </nav>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Question Detail Modal */}
      {activeQuestion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={activeQuestion.Title}
        >
          <div
            className="absolute inset-0 bg-[var(--bg-overlay)] backdrop-blur-md"
            onClick={() => setActiveQuestion(null)}
          />

          <div className="relative w-full max-w-4xl max-h-[92vh] rounded-2xl glass-modal flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 sm:px-7 sm:py-5 border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <Badge tone="neutral">{activeQuestion.Topic}</Badge>
                  <Badge tone={difficultyTone(activeQuestion.Difficulty)}>
                    {activeQuestion.Difficulty}
                  </Badge>
                  {activeIndex >= 0 && (
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      #{activeIndex + 1} / {filteredQuestions.length}
                    </span>
                  )}
                </div>
                <h2 className="font-editorial text-xl sm:text-2xl font-medium text-[var(--text-primary)] leading-snug">
                  {activeQuestion.Title}
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center rounded-xl glass-pill p-0.5">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => navigateQuestion(-1)}
                    title="Previous Question (Left Arrow)"
                    aria-label="Previous question"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex < 0 || activeIndex >= filteredQuestions.length - 1}
                    onClick={() => navigateQuestion(1)}
                    title="Next Question (Right Arrow)"
                    aria-label="Next question"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <div className="w-px h-5 bg-[var(--border-subtle)] mx-0.5" />
                  <button
                    type="button"
                    onClick={pickRandom}
                    title="Pick Random Question"
                    aria-label="Pick random question"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer transition-colors"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleEditor}
                  title="Source Editor"
                  aria-label="Toggle source editor"
                  className={cn(
                    'min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer',
                    editorOpen
                      ? 'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]'
                      : 'glass-pill text-[var(--tone-amber)] hover:bg-[var(--bg-surface-hover)]'
                  )}
                >
                  <Code2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveQuestion(null)}
                  title="Close (Esc)"
                  aria-label="Close modal"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl glass-pill text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-5 sm:p-8 space-y-6">
              {/* Status Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {(() => {
                  const prog = progress[activeQuestion.Title] ?? {
                    solved: false,
                    revisit: false,
                  };
                  const isFlagged = flags.has(activeQuestion.Title);

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleProgressToggle(activeQuestion.Title, 'solved')}
                        className={cn(
                          'inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-xl border text-xs font-medium transition-all cursor-pointer',
                          prog.solved
                            ? 'bg-[var(--tone-emerald-soft)] border-[var(--tone-emerald-border)] text-[var(--tone-emerald)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Solved
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleProgressToggle(activeQuestion.Title, 'revisit')}
                        className={cn(
                          'inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-xl border text-xs font-medium transition-all cursor-pointer',
                          prog.revisit
                            ? 'bg-[var(--tone-amber-soft)] border-[var(--tone-amber-border)] text-[var(--tone-amber)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <Flag className="w-4 h-4" />
                        Revisit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleFlagToggle(activeQuestion.Title)}
                        className={cn(
                          'inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-xl border text-xs font-medium transition-all cursor-pointer',
                          isFlagged
                            ? 'bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <Bookmark className={cn('w-4 h-4', isFlagged && 'fill-current')} />
                        Flag
                      </button>
                    </>
                  );
                })()}
              </div>

              {/* Problem Statement */}
              <div className="rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] p-5 sm:p-7">
                <div className="text-xs font-medium text-[var(--text-muted)] mb-3">
                  Problem statement
                </div>
                <MathContent
                  content={displayedQuestionText}
                  className="text-[15px] sm:text-base leading-[1.75] text-[var(--text-primary)]"
                />
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  onClick={() => setSolutionVisible((prev) => !prev)}
                  className="w-full min-h-[44px]"
                >
                  {solutionVisible ? (
                    <>
                      <EyeOff className="w-4 h-4" />
                      Hide Solution
                    </>
                  ) : (
                    <>
                      <Eye className="w-4 h-4" />
                      Reveal Solution
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={() => setAiOpen((prev) => !prev)}
                  className={cn(
                    'w-full min-h-[44px]',
                    aiOpen &&
                      'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                  )}
                >
                  <Bot className="w-4 h-4" />
                  {aiOpen ? 'Hide AI Tutor' : 'Ask AI Tutor'}
                </Button>
              </div>

              {/* Gemini AI Tutor Panel */}
              {aiOpen && (
                <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2">
                      <Bot className="w-4 h-4 text-[var(--accent)]" />
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        Quant Tutor
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={openApiKeyModal}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                    >
                      {geminiKey ? 'Update API Key' : 'Set API Key'}
                    </button>
                  </div>

                  <div className="h-64 overflow-y-auto space-y-3 pr-1">
                    {chatHistory.length === 0 && !aiLoading ? (
                      <div className="h-full flex flex-col items-center justify-center text-center text-[var(--text-muted)] gap-2 px-4">
                        <Sparkles className="w-5 h-5 text-[var(--accent)]" />
                        <p className="text-xs max-w-sm leading-relaxed">
                          Ask for a hint, intuition, or step-by-step clarification on this problem.
                        </p>
                      </div>
                    ) : (
                      chatHistory.map((msg) => (
                        <div
                          key={msg.id}
                          className={cn(
                            'rounded-2xl px-4 py-3 text-sm max-w-[88%] border',
                            msg.role === 'user'
                              ? 'ml-auto bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--text-primary)] rounded-br-sm'
                              : msg.isError
                                ? 'mr-auto bg-[var(--tone-rose-soft)] border-[var(--tone-rose-border)] text-[var(--tone-rose)] rounded-bl-sm'
                                : 'mr-auto bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-primary)] rounded-bl-sm'
                          )}
                        >
                          {msg.role === 'user' ? (
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                          ) : (
                            <MathContent
                              content={msg.text}
                              className="text-sm leading-relaxed text-[var(--text-primary)]"
                            />
                          )}
                        </div>
                      ))
                    )}

                    {aiLoading && (
                      <div className="mr-auto inline-flex items-center gap-2 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                        Deriving response...
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={aiInput}
                      onChange={(e) => setAiInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSendAI();
                        }
                      }}
                      disabled={!isOnline}
                      placeholder={
                        isOnline
                          ? 'Ask about a step, boundary condition, or intuition...'
                          : 'AI Tutor requires an internet connection (questions & solutions work offline)'
                      }
                      className="glass-input flex-1 rounded-xl px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      onClick={() => void handleSendAI()}
                      disabled={!isOnline || aiLoading || !aiInput.trim()}
                      className="min-w-[44px] min-h-[44px] px-3.5 shrink-0"
                      aria-label="Send message"
                    >
                      <Send className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Solution Section */}
              {solutionVisible && (
                <div className="rounded-2xl bg-[var(--tone-emerald-soft)] border border-[var(--tone-emerald-border)] p-5 sm:p-7">
                  <div className="text-xs font-medium text-[var(--tone-emerald)] mb-3">
                    Reference solution
                  </div>
                  <MathContent
                    content={displayedSolutionText}
                    className="text-[15px] sm:text-base leading-[1.75] text-[var(--text-primary)]"
                  />
                </div>
              )}

              {/* Source Editor */}
              {editorOpen && (
                <div className="rounded-2xl bg-[var(--bg-inset)] border border-[var(--tone-amber-border)] p-4 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 text-[var(--tone-amber)]">
                      <Code2 className="w-4 h-4" />
                      <span className="text-sm font-semibold">
                        Source Editor (Live Preview)
                      </span>
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => void handleAutoFixFormat()}
                      disabled={autoFixing}
                      className="min-h-[44px] bg-[var(--tone-violet-soft)] border-[var(--tone-violet-border)] text-[var(--tone-violet)]"
                    >
                      {autoFixing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {autoFixing ? 'Formatting...' : 'Auto-Fix Format (AI)'}
                    </Button>
                  </div>

                  {!user && (
                    <div className="rounded-xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[var(--tone-amber)]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Guest mode active — Supabase cloud updates are disabled. You can still preview edits and copy the formatted JSON.
                      </span>
                    </div>
                  )}

                  {usingFallback && user && (
                    <div className="rounded-xl bg-[var(--tone-amber-soft)] border border-[var(--tone-amber-border)] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[var(--tone-amber)]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Viewing offline sample questions — cloud save is disabled until Supabase reconnects.
                      </span>
                    </div>
                  )}

                  {autoFixNotice && (
                    <div className="rounded-xl bg-[var(--tone-violet-soft)] border border-[var(--tone-violet-border)] px-3.5 py-2.5 text-xs text-[var(--tone-violet)]">
                      {autoFixNotice}
                    </div>
                  )}

                  {saveSourceError && (
                    <div className="rounded-xl bg-[var(--tone-rose-soft)] border border-[var(--tone-rose-border)] px-3.5 py-2.5 text-xs text-[var(--tone-rose)] font-mono">
                      {saveSourceError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Question Source
                    </label>
                    <textarea
                      value={rawQuestion}
                      onChange={(e) => setRawQuestion(e.target.value)}
                      rows={5}
                      className="glass-input w-full rounded-xl p-3.5 font-mono text-base sm:text-sm resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Solution Source
                    </label>
                    <textarea
                      value={rawSolution}
                      onChange={(e) => setRawSolution(e.target.value)}
                      rows={6}
                      className="glass-input w-full rounded-xl p-3.5 font-mono text-base sm:text-sm resize-y"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Button
                      type="button"
                      variant={saveSourceStatus === 'saved' ? 'emerald' : 'primary'}
                      size="lg"
                      onClick={() => void handleSaveSource()}
                      disabled={!user || usingFallback || savingSource || !isOnline}
                      className="w-full min-h-[44px]"
                    >
                      {savingSource ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving to Cloud...
                        </>
                      ) : saveSourceStatus === 'saved' ? (
                        <>
                          <Check className="w-4 h-4" />
                          Saved to Cloud
                        </>
                      ) : (
                        <>
                          <Cloud className="w-4 h-4" />
                          Save Updates
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="lg"
                      onClick={() => void handleCopyJson()}
                      className="w-full min-h-[44px]"
                    >
                      {copiedJson ? (
                        <>
                          <Check className="w-4 h-4 text-[var(--tone-emerald)]" />
                          JSON Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copy JSON
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}

              {/* Keyboard hint footer */}
              <div className="hidden sm:flex pt-3 border-t border-[var(--border-subtle)] items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Use Left / Right arrows to browse filtered list</span>
                <span>ESC to close</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gemini API Key Modal */}
      {apiKeyModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Configure Gemini API Key"
        >
          <div
            className="absolute inset-0 bg-[var(--bg-overlay)] backdrop-blur-md"
            onClick={() => setApiKeyModalOpen(false)}
          />
          <Panel elevated accent="accent" className="relative w-full max-w-md z-10">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-editorial text-lg font-medium text-[var(--text-primary)] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--accent)]" />
                Gemini API Key
              </h3>
              <button
                type="button"
                onClick={() => setApiKeyModalOpen(false)}
                aria-label="Close API key modal"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mb-4 leading-relaxed">
              Stored strictly in your browser&apos;s{' '}
              <code className="font-mono text-[var(--accent)]">localStorage</code> for the AI Quant
              Tutor and LaTeX Auto-Fixer. Leave empty to clear.
            </p>
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveApiKey();
              }}
              placeholder="AIza..."
              autoFocus
              className="glass-input w-full rounded-xl px-3.5 py-2.5 min-h-[44px] font-mono text-base sm:text-sm mb-4"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => setApiKeyModalOpen(false)}
                className="min-h-[44px]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="lg"
                onClick={saveApiKey}
                className="min-h-[44px]"
              >
                Save Key
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
