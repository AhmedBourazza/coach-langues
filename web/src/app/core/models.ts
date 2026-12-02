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
  isDemo?: boolean;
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
  /** « error » (faute) ou « suggestion » (correct mais peu naturel). */
  kind?: 'error' | 'suggestion';
  category?: string | null;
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
  /** Comment un natif dirait la phrase (si elle sonne peu naturelle). */
  natural?: string | null;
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
  /** Unité du parcours dont c'est la scène (sinon scène libre). */
  unitId?: number | null;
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
  /** Missions de l'unité réussies (même ordre que les missions). */
  missions?: boolean[] | null;
}

export interface SessionSummary {
  sessionId: string;
  scenarioTitle: string;
  scenarioSlug: string;
  stats: {
    learnerMessages: number;
    messagesWithoutError: number;
    corrections: number;
    newWords: number;
    durationMinutes: number;
  };
  feedback: SessionFeedback | null;
  words: NewWord[];
  phrases?: { said: string; natural: string }[] | null;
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
  sceneSlug?: string | null;
}

export interface VocabularyList {
  language: string;
  stats: { total: number; due: number; mastered: number };
  items: VocabularyItem[];
}

export const MAX_BOX = 5;

/** Langues maternelles et langues apprises proposées (libellés dans les traductions : language.<code>). */
export const NATIVE_LANGUAGES = ['fr', 'ar', 'en', 'es', 'de'] as const;
export const TARGET_LANGUAGES = ['en', 'fr'] as const;
export const LEVEL_CODES: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

let defaultError = () => 'Something went wrong.';
/** Message d'erreur par défaut, dans la langue du site (réglé par le service de traduction). */
export function setDefaultErrorText(text: () => string) { defaultError = text; }

/** Extrait le message d'erreur renvoyé par l'API. */
export function apiError(err: unknown, fallback = defaultError()): string {
  const e = err as { error?: { message?: string; errors?: Record<string, string[]> } };
  if (e?.error?.message) return e.error.message;
  const first = e?.error?.errors && Object.values(e.error.errors)[0]?.[0];
  return first ?? fallback;
}
