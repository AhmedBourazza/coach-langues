import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Correction } from './models';

export type GameId = 'interpreter' | 'detective' | 'words';
export interface GameStat { game: GameId; best: number | null; played: number }
export interface GamesOverview { games: GameStat[]; aiGamesLeftToday: number | null; notebookWords: number }

export interface InterpreterRound { id: string; items: { context: string; source: string }[] }
export interface InterpreterResult {
  index: number; meaning: 'correct' | 'partial' | 'wrong'; meaningNote: string;
  corrections: Correction[]; natural: string | null; reference: string; points: number;
}
export interface HiddenError { wrong: string; right: string; explanation: string }
export interface DetectiveText { title: string; text: string; errors: HiddenError[] }
export interface DetectiveRound { id: string; texts: DetectiveText[] }
export interface WordRaceRound { id: string; language: string; items: { term: string; options: string[]; answer: number }[] }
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
  startWords() { return firstValueFrom(this.http.post<WordRaceRound>('/api/games/words', {})); }
  finish(game: GameId, id: string, score: number) {
    return firstValueFrom(this.http.post<FinishResult>(`/api/games/${game}/${id}/finish`, { score }));
  }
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
