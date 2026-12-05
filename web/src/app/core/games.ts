import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Correction, apiError } from './models';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';

/** Ce que l'apprenant a écrit ou dit (intact) et sa version corrigée, renvoyés à part par le serveur. */
export interface Checked { original: string; corrected: string; spoken: boolean }

export type GameId = 'shadowing' | 'interpreter' | 'detective' | 'words' | 'whoami' | 'describe' | 'story';
export interface GameStat { game: GameId; best: number | null; played: number }
export interface GamesOverview { games: GameStat[]; notebookWords: number }

export interface InterpreterRound { id: string; items: { context: string; source: string }[] }
export interface InterpreterResult extends Checked {
  index: number; meaning: 'correct' | 'partial' | 'wrong'; meaningNote: string;
  corrections: Correction[]; natural: string | null; reference: string; points: number;
}
export interface HiddenError { wrong: string; right: string; explanation: string }
export interface DetectiveText { title: string; text: string; errors: HiddenError[] }
export interface DetectiveRound { id: string; texts: DetectiveText[] }
export interface ShadowingRound { id: string; language: string; lines: { text: string; translation: string }[] }
export interface WordRaceRound { id: string; language: string; items: { term: string; options: string[]; answer: number }[] }
export interface WhoAmIRound { id: string; category: string; maxQuestions: number }
export interface AskResult extends Checked {
  kind: 'question' | 'guess' | 'giveup'; answer: 'yes' | 'no' | 'sometimes' | 'unclear';
  solved: boolean; over: boolean; corrections: Correction[]; questionsLeft: number; secret: string | null;
}
export interface DescribeWord { word: string; forbidden: string[]; translation: string }
export interface DescribeRound { id: string; words: DescribeWord[] }
export interface DescribeResult extends Checked {
  rejected: boolean; forbiddenWord: string | null; guess: string | null; found: boolean; attemptsLeft: number; corrections: Correction[];
}
export interface StoryRound { id: string; opening: string; turns: number }
export interface StoryResult extends Checked { corrections: Correction[]; natural: string | null; next: string; done: boolean; turnsLeft: number }
export const STORY_STARTERS = 9;

export interface FinishResult { score: number; best: number; record: boolean }

@Injectable({ providedIn: 'root' })
export class GamesService {
  private http = inject(HttpClient);
  overview() { return firstValueFrom(this.http.get<GamesOverview>('/api/games')); }
  startInterpreter() { return firstValueFrom(this.http.post<InterpreterRound>('/api/games/interpreter', {})); }
  answer(id: string, index: number, text: string, spoken: boolean) {
    return firstValueFrom(this.http.post<InterpreterResult>(`/api/games/interpreter/${id}/answer`, { index, text, spoken }));
  }
  startDetective() { return firstValueFrom(this.http.post<DetectiveRound>('/api/games/detective', {})); }
  startShadowing() { return firstValueFrom(this.http.post<ShadowingRound>('/api/games/shadowing', {})); }
  startWords() { return firstValueFrom(this.http.post<WordRaceRound>('/api/games/words', {})); }
  startWhoAmI() { return firstValueFrom(this.http.post<WhoAmIRound>('/api/games/whoami', {})); }
  ask(id: string, text: string, spoken = false) { return firstValueFrom(this.http.post<AskResult>(`/api/games/whoami/${id}/ask`, { text, spoken })); }
  hint(id: string) { return firstValueFrom(this.http.post<{ hint: string; hintsLeft: number }>(`/api/games/whoami/${id}/hint`, {})); }
  giveUp(id: string) { return firstValueFrom(this.http.post<AskResult>(`/api/games/whoami/${id}/giveup`, {})); }
  startDescribe() { return firstValueFrom(this.http.post<DescribeRound>('/api/games/describe', {})); }
  attempt(id: string, index: number, text: string, spoken = false) {
    return firstValueFrom(this.http.post<DescribeResult>(`/api/games/describe/${id}/attempt`, { index, text, spoken }));
  }
  startStory(starter: number) { return firstValueFrom(this.http.post<StoryRound>('/api/games/story', { starter })); }
  storyTurn(id: string, text: string, spoken = false) {
    return firstValueFrom(this.http.post<StoryResult>(`/api/games/story/${id}/turn`, { text, spoken }));
  }
  finish(game: GameId, id: string, score: number) {
    return firstValueFrom(this.http.post<FinishResult>(`/api/games/${game}/${id}/finish`, { score }));
  }
}

/**
 * Message d'erreur d'une réponse de jeu. Réponse refusée car pas dans la langue apprise (422) : on nomme la langue
 * attendue et les mots à remplacer ; la réponse n'a été ni comptée ni notée.
 */
export function answerError(e: unknown, i18n: I18n, target: string | null | undefined): string {
  if (e instanceof HttpErrorResponse && e.status === 422 && (e.error?.code === 'wrong_language' || e.error?.code === 'mixed_language')) {
    const lang = i18n.t(`language.${target ?? 'en'}` as TextKey);
    const foreign: string[] = Array.isArray(e.error?.foreign) ? e.error.foreign : [];
    if (e.error.code === 'wrong_language') return i18n.t('games.wrongLanguage', { lang });
    return foreign.length
      ? i18n.t('games.mixedLanguage', { lang, words: foreign.map(w => `« ${w} »`).join(', ') })
      : i18n.t('games.mixedLanguageShort', { lang });
  }
  return apiError(e);
}

/** Découpe un texte en mots et séparateurs, en marquant les mots qui font partie d'une faute cachée. */
export interface Token { text: string; word: boolean; error: number | null }

export function tokenize(text: string, errors: HiddenError[]): Token[] {
  const spans = errors.map((e, i) => ({ i, start: wholeWordIndex(text, e.wrong), length: e.wrong.length }))
    .filter(s => s.start >= 0);
  const tokens: Token[] = [];
  const re = /[\p{L}\p{N}'’-]+|[^\p{L}\p{N}'’-]+/gu;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const word = /[\p{L}\p{N}]/u.test(m[0]);
    const span = spans.find(s => start >= s.start && start < s.start + s.length);
    tokens.push({ text: m[0], word, error: word && span ? span.i : null });
  }
  return tokens;
}

function wholeWordIndex(text: string, part: string): number {
  let i = text.indexOf(part);
  while (i >= 0) {
    const before = i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]);
    const after = i + part.length >= text.length || !/[\p{L}\p{N}]/u.test(text[i + part.length]);
    if (before && after) return i;
    i = text.indexOf(part, i + 1);
  }
  return -1;
}
