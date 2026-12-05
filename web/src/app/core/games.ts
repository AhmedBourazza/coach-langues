import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Correction, apiError } from './models';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';

/** Ce que l'apprenant a écrit ou dit (intact) et sa version corrigée, renvoyés à part par le serveur. */
export interface Checked { original: string; corrected: string; spoken: boolean }

export type GameId = 'voicemail' | 'shadowing' | 'interpreter' | 'detective' | 'whoami' | 'describe' | 'story';

/** Fiche d'un jeu : adresse, icône, compétences travaillées, durée. Textes : game.<id>.title / tagline / do / goal / step1-3. */
export interface GameInfo { id: GameId; route: string; icon: string; skills: TextKey[]; minutes: number }
export const GAMES: GameInfo[] = [
  { id: 'voicemail', route: 'messagerie', icon: 'phone', skills: ['games.skill.listening', 'games.skill.vocabulary'], minutes: 5 },
  { id: 'whoami', route: 'qui-suis-je', icon: 'question', skills: ['games.skill.questions', 'games.skill.logic'], minutes: 5 },
  { id: 'describe', route: 'devine', icon: 'chat', skills: ['games.skill.explaining', 'games.skill.vocabulary'], minutes: 5 },
  { id: 'interpreter', route: 'interprete', icon: 'headset', skills: ['games.skill.translation', 'games.skill.grammar'], minutes: 5 },
  { id: 'detective', route: 'detective', icon: 'search', skills: ['games.skill.grammar', 'games.skill.spelling'], minutes: 4 },
  { id: 'shadowing', route: 'repete', icon: 'repeat', skills: ['games.skill.pronunciation', 'games.skill.fluency'], minutes: 4 },
  { id: 'story', route: 'histoire', icon: 'book', skills: ['games.skill.writing', 'games.skill.creativity'], minutes: 6 },
];
export type GameText = 'title' | 'tagline' | 'do' | 'goal' | 'step1' | 'step2' | 'step3';
export const gameText = (id: GameId, part: GameText) => `game.${id}.${part}` as TextKey;
export const gameInfo = (id: GameId) => GAMES.find(g => g.id === id)!;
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
export interface VoicemailQuestion { question: string; options: string[] }
export interface VoicemailMessage { caller: string; transcript: string; questions: VoicemailQuestion[]; keyPhrase: string | null; keyTranslation: string | null }
export interface VoicemailRound { id: string; language: string; messages: VoicemailMessage[] }
export interface VoicemailAnswer { correct: boolean; answer: number; evidence: string }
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
  startVoicemail() { return firstValueFrom(this.http.post<VoicemailRound>('/api/games/voicemail', {})); }
  answerVoicemail(id: string, message: number, question: number, choice: number) {
    return firstValueFrom(this.http.post<VoicemailAnswer>(`/api/games/voicemail/${id}/answer`, { message, question, choice }));
  }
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

/**
 * Mot à faire deviner ou mot interdit présent dans une description (même règle que le serveur : mots entiers, et formes
 * proches pour les mots de 4 lettres ou plus, « umbrellas » contient « umbrella »). Renvoie le mot fautif, ou null.
 */
export function forbiddenUsed(description: string, banned: string[]): string | null {
  const norm = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\-\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const text = norm(description);
  const tokens = text.split(' ').filter(Boolean);
  for (const b of banned) {
    const parts = norm(b).split(' ').filter(Boolean);
    if (parts.length > 1 && text.includes(parts.join(' '))) return b;
    if (parts.length === 1 && tokens.some(t => t === parts[0] || (parts[0].length >= 4 && t.startsWith(parts[0])))) return b;
  }
  return null;
}

/** Passages à surligner dans un texte (preuves d'une réponse), en segments marqués ou non. */
export function highlight(text: string, parts: string[]): { text: string; mark: boolean }[] {
  const ranges: [number, number][] = [];
  const lower = text.toLowerCase();
  for (const p of parts.filter(x => x.trim())) {
    const i = lower.indexOf(p.toLowerCase());
    if (i >= 0) ranges.push([i, i + p.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const out: { text: string; mark: boolean }[] = [];
  let pos = 0;
  for (const [start, end] of ranges) {
    if (end <= pos) continue;
    const from = Math.max(start, pos);
    if (from > pos) out.push({ text: text.slice(pos, from), mark: false });
    out.push({ text: text.slice(from, end), mark: true });
    pos = end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), mark: false });
  return out;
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
