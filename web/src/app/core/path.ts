import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CefrLevel } from './models';

export interface UnitSteps { lesson: boolean; practice: number | null; scene: boolean; quiz: number | null }
export interface UnitSummary {
  id: number; level: CefrLevel; order: number; slug: string; scenarioSlug: string;
  status: 'locked' | 'available' | 'done'; steps: UnitSteps;
}
export interface LearningPath { language: string; level: CefrLevel; currentUnitId: number | null; units: UnitSummary[] }

export interface LessonWord { term: string; translation: string; example: string }
export interface Exercise {
  type: 'choice' | 'gap' | 'order' | 'translate' | 'listen';
  prompt: string; sentence?: string | null; options?: string[] | null; answerIndex?: number | null;
  answers?: string[] | null; words?: string[] | null; explanation: string;
}
export interface LessonContent {
  words: LessonWord[];
  grammar: { title: string; explanation: string; examples: { target: string; translation: string }[] };
  exercises: Exercise[]; quiz: Exercise[]; missions: string[];
}
export interface UnitDetail { unit: UnitSummary; content: LessonContent; scenarioId: number }
export interface QuizResult { score: number; passed: boolean; correct: boolean[]; steps: UnitSteps; nextUnitId: number | null }

/** Parcours guidé : unités, contenu, avancement. */
@Injectable({ providedIn: 'root' })
export class PathService {
  private http = inject(HttpClient);
  path() { return firstValueFrom(this.http.get<LearningPath>('/api/units')); }
  unit(id: number) { return firstValueFrom(this.http.get<UnitDetail>(`/api/units/${id}`)); }
  lessonDone(id: number) { return firstValueFrom(this.http.post<UnitSteps>(`/api/units/${id}/lesson`, {})); }
  practice(id: number, score: number) { return firstValueFrom(this.http.post<UnitSteps>(`/api/units/${id}/practice`, { score })); }
  quiz(id: number, answers: (string | null)[]) { return firstValueFrom(this.http.post<QuizResult>(`/api/units/${id}/quiz`, { answers })); }
}

/** Vérification locale d'un exercice (mêmes règles que le serveur : casse et ponctuation ignorées). */
export function normalizeAnswer(s: string) {
  return s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\- ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function isCorrect(e: Exercise, answer: string | null): boolean {
  if (answer === null) return false;
  if (e.type === 'choice') return Number(answer) === e.answerIndex;
  const given = expand(normalizeAnswer(answer));
  return (e.answers ?? []).some(a => expand(normalizeAnswer(a)) === given);
}

/** « I'm » et « I am » sont toutes deux justes (mêmes règles que le serveur). */
const CONTRACTIONS: Record<string, string> = {
  "i'm": 'i am', "you're": 'you are', "we're": 'we are', "they're": 'they are', "he's": 'he is', "she's": 'she is',
  "it's": 'it is', "that's": 'that is', "there's": 'there is', "what's": 'what is', "don't": 'do not', "doesn't": 'does not',
  "didn't": 'did not', "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "can't": 'cannot', "won't": 'will not',
  "i'd": 'i would', "i'll": 'i will', "i've": 'i have', "you've": 'you have', "we've": 'we have', "haven't": 'have not',
  "hasn't": 'has not', "let's": 'let us', "couldn't": 'could not', "wouldn't": 'would not', "shouldn't": 'should not',
};

function expand(s: string) {
  return s.split(' ').map(w => CONTRACTIONS[w] ?? w).join(' ').replace('can not', 'cannot');
}

export function correctAnswer(e: Exercise): string {
  return e.type === 'choice' ? (e.options?.[e.answerIndex ?? 0] ?? '') : (e.answers?.[0] ?? '');
}
