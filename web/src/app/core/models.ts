export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  nativeLanguage: string | null;
  targetLanguage: string | null;
  level: CefrLevel;
  goal: string | null;
  isPremium: boolean;
  onboardingDone: boolean;
}

export interface AuthResponse {
  token: string;
  profile: Profile;
}

export interface Scenario {
  id: number;
  slug: string;
  title: string;
  description: string;
  minLevel: CefrLevel;
}

export interface Correction {
  original: string;
  corrected: string;
  explanation: string;
}

export interface NewWord {
  term: string;
  translation: string;
  example: string | null;
}

export interface Message {
  id: string;
  role: 'User' | 'Assistant';
  content: string;
  corrections: Correction[];
  createdAt: string;
}

export interface Usage {
  sessionsToday: number;
  dailyLimit: number | null;
}

export interface Session {
  id: string;
  scenario: Scenario;
  targetLanguage: string;
  startedAt: string;
  endedAt: string | null;
  messages: Message[];
  words: NewWord[];
  usage: Usage;
}

export interface RecurringError {
  pattern: string;
  example: string;
  tip: string;
}

export interface SessionFeedback {
  score: number;
  headline: string;
  strengths: string[];
  recurringErrors: RecurringError[];
  advice: string;
}

export interface SessionSummary {
  sessionId: string;
  scenarioTitle: string;
  stats: {
    learnerMessages: number;
    messagesWithoutError: number;
    corrections: number;
    newWords: number;
    durationMinutes: number;
  };
  feedback: SessionFeedback | null;
  words: NewWord[];
}

export interface TurnResponse {
  userMessage: Message;
  assistantMessage: Message;
  newWords: NewWord[];
}

export interface VocabularyItem {
  id: string;
  term: string;
  translation: string;
  example: string | null;
  box: number;
  due: boolean;
  nextReviewAt: string;
  createdAt: string;
}

export interface VocabularyList {
  language: string;
  stats: { total: number; due: number; mastered: number };
  items: VocabularyItem[];
}

export const MAX_BOX = 5;

export const LANGUAGES: Record<string, string> = {
  fr: 'Français',
  en: 'Anglais',
  ar: 'Arabe',
  es: 'Espagnol',
  de: 'Allemand',
};

export const LEVELS: { value: CefrLevel; label: string }[] = [
  { value: 'A1', label: 'A1 — Débutant' },
  { value: 'A2', label: 'A2 — Élémentaire' },
  { value: 'B1', label: 'B1 — Intermédiaire' },
  { value: 'B2', label: 'B2 — Avancé' },
  { value: 'C1', label: 'C1 — Autonome' },
];

/** Extrait le message d'erreur renvoyé par l'API. */
export function apiError(err: unknown, fallback = 'Une erreur est survenue.'): string {
  const e = err as { error?: { message?: string; errors?: Record<string, string[]> } };
  if (e?.error?.message) return e.error.message;
  const first = e?.error?.errors && Object.values(e.error.errors)[0]?.[0];
  return first ?? fallback;
}
