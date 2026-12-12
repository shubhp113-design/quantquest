export interface Question {
  Title: string;
  Topic: string;
  Difficulty: 'Easy' | 'Medium' | 'Hard' | string;
  Question: string;
  Solution: string;
}

export interface QuestionProgress {
  solved: boolean;
  revisit: boolean;
}

export type QuestionProgressMap = Record<string, QuestionProgress>;

export interface QuizQuestion {
  id: number;
  question: string;
  options?: string[];
  correct: string;
  explanation: string;
}

export interface GameScore {
  id?: string | number;
  user_id?: string;
  game_type: string;
  score: number;
  speed: number;
  played_at: string;
}

export type FirmTrackId = 'mako' | 'davinci' | 'maven' | 'susq_qe' | 'susq_psa';

export interface FirmTrackMeta {
  id: FirmTrackId;
  name: string;
  shortName: string;
  focus: string;
  description: string;
  format: 'mcq' | 'open';
  questionCount: number;
  accent: 'sky' | 'cyan' | 'rose' | 'emerald' | 'amber';
}

export type AuthMode = 'loading' | 'authenticated' | 'guest' | 'unauthenticated';
