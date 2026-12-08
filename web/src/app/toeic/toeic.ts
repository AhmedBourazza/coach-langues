import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { registerTexts } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { TOEIC_AR, TOEIC_EN, TOEIC_FR } from '../core/i18n/toeic';

// Textes du module, chargés avec lui (pas dans le bundle initial).
registerTexts({ en: TOEIC_EN, fr: TOEIC_FR, ar: TOEIC_AR });

// ---------- Modèles (mêmes formes que l'API /api/exams/toeic) ----------

export type SessionKind = 'placement' | 'lesson' | 'check' | 'practice' | 'review' | 'mini' | 'mock';
export type Phase = 'listening' | 'reading' | 'done';

export interface ScoreRange { low: number; mid: number; high: number }
export interface ExamLine { voice: string; text: string }
export interface ExamPassage { kind: string; title: string | null; body: string }
export interface ExamGraphic { title: string; rows: string[][] }

export interface QuestionView { index: number; prompt: string | null; options: string[] | null; optionCount: number }
export interface QuestionReveal {
  index: number; answer: number; options: string[]; explanation: string; why: (string | null)[] | null; skill: string; tip: string | null;
}
export interface ItemReveal { transcript: ExamLine[] | null; questions: QuestionReveal[] }
export interface ItemView {
  id: string; part: number; difficulty: number; topic: string | null; kind: string | null; photo: string | null; text: string | null;
  passages: ExamPassage[] | null; graphic: ExamGraphic | null; segments: string[]; questions: QuestionView[]; generated: boolean;
  reveal?: ItemReveal | null;
}
export interface AnswerView {
  itemId: string; question: number; choice: number | null; flagged: boolean; seconds: number;
  correct?: boolean | null; reveal?: QuestionReveal | null; transcript?: ExamLine[] | null;
}
export interface AttemptView {
  id: string; kind: SessionKind; ref: string | null; feedback: boolean; timed: boolean; phase: Phase;
  readingSeconds: number | null; readingRemaining: number | null; questions: number; items: ItemView[]; answers: AnswerView[];
  submitted: boolean; freshLeft?: number | null;
}

export interface SectionResult { correct: number; total: number; estimate: ScoreRange | null; cefr: string | null }
export interface PartResult { part: number; correct: number; total: number; unanswered: number; averageSeconds: number | null; targetSeconds: number }
export interface SkillResult { skill: string; domain: string; correct: number; total: number }
export interface AbilityResult { ability: string; correct: number; total: number }
export interface DomainScore { domain: string; correct: number; total: number; percent: number }
export interface Diagnosis { domains: DomainScore[]; strengths: string[]; gaps: string[]; readingPace: number | null; level: string }
export interface AttemptResult {
  correct: number; total: number; unanswered: number; listening: SectionResult | null; reading: SectionResult | null;
  estimate: ScoreRange | null; parts: PartResult[]; skills: SkillResult[]; abilities: AbilityResult[];
  readingUsedSeconds: number | null; passed: boolean | null; diagnosis: Diagnosis | null;
}
export interface CorrectionView { item: ItemView; answers: AnswerView[] }
export interface ResultView {
  id: string; kind: SessionKind; ref: string | null; startedAt: string; submittedAt: string; result: AttemptResult; items: CorrectionView[];
}

export interface ExamProfile {
  targetScore: number | null; examDate: string | null; minutesPerDay: number; daysLeft: number | null; level: Level | null; knownScore: number | null;
}
export interface ProfileRequest { targetScore: number | null; examDate: string | null; minutesPerDay: number; level: Level | null; knownScore: number | null }
export interface MasteryView { key: string; percent: number | null; answers: number; correct: number; weak: boolean }
export interface TrendPoint { id: string; kind: SessionKind; at: string; listening: number | null; reading: number | null; total: number | null }
export interface ErrorView { skill: string; wrong: number; total: number }
export interface PaceView { part: number; averageSeconds: number | null; targetSeconds: number }
export interface StatsView { answers: number; correct: number; successRate: number | null; pace: PaceView[]; activeDays: number; studyMinutes: number }
export interface PlanStep { kind: SessionKind; ref: string | null; minutes: number; reason: string }
export interface AttemptSummary {
  id: string; kind: SessionKind; ref: string | null; startedAt: string; submittedAt: string | null; correct: number | null; total: number | null;
  listening: number | null; reading: number | null; answered: number; questions: number;
}
export interface Overview {
  profile: ExamProfile | null; placementDone: boolean; diagnosis: Diagnosis | null; estimate: ScoreRange | null; estimateKind: SessionKind | null;
  estimateAt: string | null; gap: number | null; trend: TrendPoint[]; parts: MasteryView[]; skills: MasteryView[]; stats: StatsView;
  errors: ErrorView[]; reviewsDue: number; reviewsTotal: number; plan: PlanStep[]; lessonsMastered: number; lessonsTotal: number;
  nextLesson: string | null; recent: AttemptSummary[]; resume: AttemptSummary | null;
}

export type LessonStatus = 'new' | 'started' | 'mastered';
export interface LessonSummary {
  id: string; title: string; objective: string; part: number | null; skills: string[]; minutes: number; status: LessonStatus; bestCheck: number | null;
}
export interface ChapterView { id: string; title: string; lessons: LessonSummary[] }
export interface ModuleView { id: string; title: string; summary: string; chapters: ChapterView[]; mastered: number; total: number }
export interface CourseView { modules: ModuleView[]; next: string | null }
export interface LessonBlock { type: 'text' | 'strategy' | 'traps' | 'glossary' | 'example'; title: string | null; body: string | null; points: string[] | null; example: ItemView | null }
export interface LessonView {
  id: string; title: string; objective: string; part: number | null; skills: string[]; minutes: number; blocks: LessonBlock[];
  practiceCount: number; checkCount: number; timed: boolean; status: LessonStatus; bestCheck: number | null; next: string | null;
}
/** Fiches de grammaire : explications en français, exemples en anglais traduits. */
export type GrammarLevel = 'A2' | 'B1' | 'B2' | 'C1';
export interface GrammarSheetSummary { id: string; title: string; summary: string; level: GrammarLevel; skill: string | null; lessons: string[] }
export interface GrammarTheme { id: string; title: string; summary: string; sheets: GrammarSheetSummary[] }
export interface GrammarExample { en: string; fr: string; note?: string | null }
export interface GrammarSection {
  title: string; body?: string | null; points?: string[] | null; table?: { head: string[]; rows: string[][] } | null; examples?: GrammarExample[] | null;
}
export interface GrammarMistake { wrong: string; right: string; why: string }
export interface GrammarCheck { sentence: string; options: string[]; answer: number; why: string }
export interface GrammarSheet extends GrammarSheetSummary {
  theme: string; sections: GrammarSection[]; mistakes: GrammarMistake[]; toeic?: string | null; checks: GrammarCheck[];
  previous?: GrammarSheetSummary | null; next?: GrammarSheetSummary | null;
}
export interface MockView { id: string; questions: number; last: AttemptSummary | null; open: AttemptSummary | null }
export interface GenerateResult { generated: number; available: number; spent: boolean }
export interface SegmentText { text: string; voice: string; locale: string; female: boolean }
/** Annonce d'une partie : lue par le surveillant (Listening) ou imprimée (Reading). Voir DIRECTION. */
export interface Direction { number: number; spoken: boolean; text: string }

/** difficulty : 1 à 3 pour un entraînement à difficulté fixe (sans valeur : adaptée à la maîtrise). */
export interface StartRequest { kind: SessionKind; ref?: string | null; count?: number; timed?: boolean; fresh?: boolean; difficulty?: number | null }

const BASE = '/api/exams/toeic';

/** Appels à l'API du TOEIC. Aucun n'appelle de modèle d'IA, sauf generate (crédits). */
@Injectable({ providedIn: 'root' })
export class ToeicService {
  private http = inject(HttpClient);

  overview() { return firstValueFrom(this.http.get<Overview>(BASE)); }
  saveProfile(p: ProfileRequest) {
    return firstValueFrom(this.http.put<ExamProfile>(`${BASE}/profile`, p));
  }
  /** Annonces des parties : les mêmes pour tous, gardées après le premier chargement. */
  directions(): Promise<Direction[]> {
    return (this.directionsCache ??= firstValueFrom(this.http.get<Direction[]>(`${BASE}/directions`))
      .catch(e => { this.directionsCache = null; throw e; }));
  }
  private directionsCache: Promise<Direction[]> | null = null;
  course() { return firstValueFrom(this.http.get<CourseView>(`${BASE}/course`)); }
  lesson(id: string) { return firstValueFrom(this.http.get<LessonView>(`${BASE}/lessons/${encodeURIComponent(id)}`)); }
  /** Le sommaire de la grammaire ne change pas pendant la session : un seul appel. */
  private grammarCache?: Promise<GrammarTheme[]>;
  grammar() {
    return (this.grammarCache ??= firstValueFrom(this.http.get<GrammarTheme[]>(`${BASE}/grammar`))
      .catch(e => { this.grammarCache = undefined; throw e; }));
  }
  grammarSheet(id: string) { return firstValueFrom(this.http.get<GrammarSheet>(`${BASE}/grammar/${encodeURIComponent(id)}`)); }
  mocks() { return firstValueFrom(this.http.get<MockView[]>(`${BASE}/mocks`)); }
  history(kind?: SessionKind) {
    return firstValueFrom(this.http.get<AttemptSummary[]>(`${BASE}/attempts${kind ? `?kind=${kind}` : ''}`));
  }
  start(req: StartRequest) { return firstValueFrom(this.http.post<AttemptView>(`${BASE}/attempts`, req)); }
  attempt(id: string) { return firstValueFrom(this.http.get<AttemptView>(`${BASE}/attempts/${id}`)); }
  answer(id: string, a: { itemId: string; question: number; choice: number | null; seconds: number; flagged: boolean }) {
    return firstValueFrom(this.http.put<AnswerView>(`${BASE}/attempts/${id}/answers`, a));
  }
  startReading(id: string) { return firstValueFrom(this.http.post<AttemptView>(`${BASE}/attempts/${id}/reading`, {})); }
  submit(id: string) { return firstValueFrom(this.http.post<ResultView>(`${BASE}/attempts/${id}/submit`, {})); }
  result(id: string) { return firstValueFrom(this.http.get<ResultView>(`${BASE}/attempts/${id}/result`)); }
  generate(part: number) { return firstValueFrom(this.http.post<GenerateResult>(`${BASE}/generate`, { part })); }
}

/** Une page du module s'ouvre en haut (le routeur garde sinon la position de la page précédente). */
export function scrollTop() {
  globalThis.scrollTo?.({ top: 0 });
}

// ---------- Définition de l'examen (côté affichage) ----------

export const PARTS = [
  { part: 1, section: 'listening', questions: 6, options: 4 },
  { part: 2, section: 'listening', questions: 25, options: 3 },
  { part: 3, section: 'listening', questions: 39, options: 4 },
  { part: 4, section: 'listening', questions: 30, options: 4 },
  { part: 5, section: 'reading', questions: 30, options: 4 },
  { part: 6, section: 'reading', questions: 16, options: 4 },
  { part: 7, section: 'reading', questions: 54, options: 4 },
] as const;

/** Numéros des annonces (mêmes que l'API) : début et fin du Listening, début du Reading avec ou sans chrono. */
export const DIRECTION = { listeningStart: 0, listeningEnd: 8, readingTimed: 9, readingUntimed: 10 } as const;
/** Séances qui se déroulent comme l'examen : chaque partie y est annoncée. */
export const ANNOUNCED_KINDS: SessionKind[] = ['mock', 'mini', 'placement'];

/**
 * Niveaux du CECRL et score TOEIC L&R minimal recommandé par ETS pour chacun (total des seuils Listening + Reading :
 * A1 60+60, A2 110+115, B1 275+275, B2 400+385, C1 490+455). Des repères, pas des seuils rigides ; pas de C2.
 */
export type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export const LEVELS: { level: Level; min: number; max: number }[] = [
  { level: 'A1', min: 120, max: 220 },
  { level: 'A2', min: 225, max: 545 },
  { level: 'B1', min: 550, max: 780 },
  { level: 'B2', min: 785, max: 940 },
  { level: 'C1', min: 945, max: 990 },
];
/** Niveau qui correspond à un score total (null sous le seuil A1). */
export function levelOf(score: number): Level | null {
  return [...LEVELS].reverse().find(l => score >= l.min)?.level ?? null;
}

/** Parties pour lesquelles on peut demander des questions neuves (la Part 1 demande des photos). */
export const GENERATED_PARTS = [2, 3, 4, 5, 6, 7];

/** Notions travaillées, par domaine (mêmes codes que l'API). */
export const SKILLS: { code: string; parts: number[]; domain: 'listening' | 'grammar' | 'vocabulary' | 'reading' }[] = [
  { code: 'photo-people', parts: [1], domain: 'listening' },
  { code: 'photo-objects', parts: [1], domain: 'listening' },
  { code: 'qr-wh', parts: [2], domain: 'listening' },
  { code: 'qr-choice', parts: [2], domain: 'listening' },
  { code: 'qr-yesno', parts: [2], domain: 'listening' },
  { code: 'qr-request', parts: [2], domain: 'listening' },
  { code: 'qr-indirect', parts: [2], domain: 'listening' },
  { code: 'gist', parts: [3, 4], domain: 'listening' },
  { code: 'detail', parts: [3, 4], domain: 'listening' },
  { code: 'next', parts: [3, 4], domain: 'listening' },
  { code: 'graphic', parts: [3, 4], domain: 'listening' },
  { code: 'intent', parts: [3, 4], domain: 'listening' },
  { code: 'word-form', parts: [5, 6], domain: 'grammar' },
  { code: 'verb', parts: [5, 6], domain: 'grammar' },
  { code: 'pronoun', parts: [5, 6], domain: 'grammar' },
  { code: 'connector', parts: [5, 6], domain: 'grammar' },
  { code: 'comparison', parts: [5, 6], domain: 'grammar' },
  { code: 'gerund-inf', parts: [5, 6], domain: 'grammar' },
  { code: 'vocabulary', parts: [5, 6], domain: 'vocabulary' },
  { code: 'synonym', parts: [7], domain: 'vocabulary' },
  { code: 'cohesion', parts: [6], domain: 'reading' },
  { code: 'text-insert', parts: [6, 7], domain: 'reading' },
  { code: 'locate', parts: [7], domain: 'reading' },
  { code: 'not-true', parts: [7], domain: 'reading' },
  { code: 'infer', parts: [7], domain: 'reading' },
  { code: 'intent-chat', parts: [7], domain: 'reading' },
  { code: 'cross', parts: [7], domain: 'reading' },
];

export const ABILITIES = ['L1', 'L2', 'L3', 'L4', 'L5', 'R1', 'R2', 'R3', 'R4', 'R5'];

/** Délai de réponse après l'audio en écoute cadencée (secondes), comme l'API. */
export function answerWindow(part: number): number {
  return part <= 2 ? 6 : part <= 4 ? 30 : 0;
}

export const LETTERS = ['A', 'B', 'C', 'D'];
export const letter = (i: number) => LETTERS[i] ?? '?';

/** Accent et voix d'un code de voix (us-w, gb-m2…) : pour la voix du navigateur et l'étiquette « accent ». */
export function voiceInfo(code: string): { locale: string; accent: 'us' | 'gb' | 'au'; female: boolean } {
  const accent = code.startsWith('gb') ? 'gb' : code.startsWith('au') ? 'au' : 'us';
  return { locale: accent === 'gb' ? 'en-GB' : accent === 'au' ? 'en-AU' : 'en-US', accent, female: /-w\d?$/.test(code) };
}

// ---------- Textes ----------

/** Les clés de traduction du module se construisent à partir des codes de l'API. */
export const tk = (key: string) => key as TextKey;
export const partName = (part: number) => tk(`toeic.part.${part}`);
export const skillName = (code: string) => tk(`toeic.skill.${code}`);
export const kindName = (kind: string) => tk(`toeic.kind.${kind}`);

/**
 * Ce sur quoi porte une séance, à afficher à côté de son mode sans le répéter : la partie ou la notion d'un
 * entraînement, le type de séance quand il précise le mode (mini-examen, test de positionnement, leçon) ; rien pour une
 * révision ou un examen blanc, que le mode nomme déjà.
 */
export function focusLabel(i18n: { t: (key: TextKey) => string }, kind: SessionKind, ref: string | null, parts: number[]): string | null {
  if (kind === 'practice') {
    const distinct = [...new Set(parts)];
    if (distinct.length === 1) return `Part ${distinct[0]} · ${i18n.t(partName(distinct[0]))}`;
    return ref?.startsWith('skill:') ? i18n.t(skillName(ref.slice(6))) : null;
  }
  const targeted = targetedParts(ref);
  if (kind === 'mini' && targeted) return `${i18n.t('toeic.kind.targeted')} · ${partsLabel(targeted)}`;
  return kind === 'review' || kind === 'mock' ? null : i18n.t(kindName(kind));
}
export const domainName = (domain: string) => tk(`toeic.domain.${domain}`);
export const abilityName = (code: string) => tk(`toeic.ability.${code}`);

/** Mode affiché dans le bandeau : sa couleur et son icône suivent le type de séance. */
export type Mode = 'learn' | 'practice' | 'review' | 'assess' | 'mock' | 'stats';
export function modeOf(kind: SessionKind): Mode {
  switch (kind) {
    case 'lesson': return 'learn';
    case 'practice': return 'practice';
    case 'review': return 'review';
    case 'mock': return 'mock';
    default: return 'assess';
  }
}

// ---------- Logique de séance (pure, testée) ----------

export interface Slot { item: ItemView; question: QuestionView; number: number; set: number }

/** Les questions d'une séance, numérotées comme sur une feuille de réponses (1 à N). */
export function slots(attempt: Pick<AttemptView, 'items'>): Slot[] {
  const out: Slot[] = [];
  attempt.items.forEach((item, set) => item.questions.forEach(q => out.push({ item, question: q, number: out.length + 1, set })));
  return out;
}

export const answerKey = (itemId: string, question: number) => `${itemId}#${question}`;

/** Index du premier ensemble de Reading (ou la longueur si la séance n'en a pas). */
export function firstReadingSet(items: ItemView[]): number {
  const i = items.findIndex(it => it.part >= 5);
  return i < 0 ? items.length : i;
}

/**
 * Ensemble où reprendre une séance : en écoute cadencée, celui qui suit le dernier entendu (on ne réécoute pas) ;
 * sinon le premier dont une question n'a pas de réponse.
 */
/**
 * Dernier ensemble d'écoute déjà entendu : celui noté sur cet appareil, ou au moins le dernier auquel on a répondu
 * (stockage effacé, autre appareil). Une évaluation ne rejoue jamais un enregistrement déjà répondu.
 */
export function lastHeard(attempt: Pick<AttemptView, 'items' | 'answers'>, heard: number): number {
  const reading = firstReadingSet(attempt.items);
  const answered = new Set(attempt.answers.filter(a => a.choice !== null).map(a => a.itemId));
  const last = attempt.items.reduce((found, it, i) => (i < reading && answered.has(it.id) ? i : found), -1);
  return Math.max(heard, last);
}

export function resumeSet(attempt: Pick<AttemptView, 'items' | 'answers' | 'phase' | 'feedback'>, heard: number): number {
  const answered = new Set(attempt.answers.filter(a => a.choice !== null).map(a => answerKey(a.itemId, a.question)));
  const reading = firstReadingSet(attempt.items);
  if (attempt.feedback) {
    // Séance corrigée aussitôt : la première question sans réponse, ou la dernière série (pour voir le bilan).
    const open = attempt.items.findIndex(it => it.questions.some(q => !answered.has(answerKey(it.id, q.index))));
    return open < 0 ? attempt.items.length - 1 : open;
  }
  if (attempt.phase === 'reading') {
    const open = attempt.items.findIndex((it, i) => i >= reading && it.questions.some(q => !answered.has(answerKey(it.id, q.index))));
    return open < 0 ? reading : open;
  }
  return Math.min(heard + 1, reading);
}

/**
 * Temps passé par question : le temps écoulé depuis la réponse précédente du même ensemble (ou son affichage) est
 * ajouté à la question qu'on vient de répondre. La somme des questions d'un ensemble égale le temps passé dessus.
 */
export class QuestionClock {
  private seconds = new Map<string, number>();
  private since = 0;

  constructor(private now: () => number = () => Date.now()) {}

  /** Un ensemble s'affiche (ou redevient visible). */
  start() { this.since = this.now(); }

  /** Secondes à envoyer pour cette question (cumul, jamais en baisse). */
  record(key: string, previous = 0): number {
    const elapsed = Math.max(0, Math.round((this.now() - this.since) / 1000));
    this.since = this.now();
    const total = Math.max(previous, this.seconds.get(key) ?? 0) + elapsed;
    this.seconds.set(key, total);
    return Math.min(total, 3600);
  }
}

/** « 12:05 » ou « 1:02:05 ». */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/** Pourcentage arrondi (null sans données). */
export const percent = (correct: number, total: number) => (total > 0 ? Math.round((100 * correct) / total) : null);

/** Les blancs d'un texte de Part 6 ([1] à [4]) et de Part 5 (____) : morceaux de texte et numéros de blanc. */
export function blanks(text: string): { text: string; blank: number | null }[] {
  const out: { text: string; blank: number | null }[] = [];
  const re = /\[(\d)\]|_{3,}/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), blank: null });
    out.push({ text: '', blank: m[1] ? Number(m[1]) : 0 });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), blank: null });
  return out;
}

/** Une ligne de discussion (Part 7) : « Nom (heure) : texte ». */
export function chatLine(line: string): { who: string; time: string | null; text: string } | null {
  const m = /^([^():]{1,40}?)\s*(?:\(([^)]{1,20})\))?\s*:\s*(.+)$/.exec(line.trim());
  return m ? { who: m[1].trim(), time: m[2] ?? null, text: m[3] } : null;
}

/**
 * Recommandations après une séance : les parties et notions les plus faibles (au moins 2 réponses, moins de 70 %),
 * de la plus faible à la moins faible.
 */
export function weakest(result: Pick<AttemptResult, 'parts' | 'skills'>, max = 3) {
  const rate = (c: number, t: number) => c / t;
  const parts = result.parts.filter(p => p.total >= 2 && rate(p.correct, p.total) < 0.7)
    .sort((a, b) => rate(a.correct, a.total) - rate(b.correct, b.total)).slice(0, max);
  const skills = result.skills.filter(s => s.total >= 2 && rate(s.correct, s.total) < 0.7)
    .sort((a, b) => rate(a.correct, a.total) - rate(b.correct, b.total) || b.total - a.total).slice(0, max);
  return { parts, skills };
}

/** Leçon du parcours qui travaille une notion (la première trouvée). */
export function lessonFor(course: CourseView | null, skill: string): LessonSummary | null {
  for (const m of course?.modules ?? []) for (const c of m.chapters) for (const l of c.lessons) if (l.skills.includes(skill)) return l;
  return null;
}

// ---------- Les quatre espaces du module ----------

/** Profil, Apprendre, Pratiquer, Se tester : les seules entrées du module, chacune avec sa couleur. */
export type Space = 'profile' | 'learn' | 'practice' | 'test';
export const SPACE_PATH: Record<Space, string> = {
  profile: '/toeic/profil', learn: '/toeic/apprendre', practice: '/toeic/pratiquer', test: '/toeic/se-tester',
};
export const SPACE_LABEL: Record<Space, string> = {
  profile: 'toeic.nav.profile', learn: 'toeic.nav.course', practice: 'toeic.nav.practice', test: 'toeic.nav.exams',
};

/** L'espace d'où vient une séance : on y revient en la quittant ou après son bilan. */
export function spaceOf(kind: SessionKind): Space {
  switch (kind) {
    case 'lesson': case 'check': return 'learn';
    case 'practice': case 'review': return 'practice';
    case 'placement': return 'profile';
    default: return 'test';
  }
}

/** Parties d'un test ciblé (« parts:2,5 ») ; null pour toute autre référence. */
export function targetedParts(ref: string | null | undefined): number[] | null {
  if (!ref?.startsWith('parts:')) return null;
  const parts = ref.slice(6).split(',').map(Number).filter(p => p >= 1 && p <= 7);
  return parts.length ? parts : null;
}
/** « Part 5 » ou « Parts 1, 2, 5 ». */
export const partsLabel = (parts: number[]) => (parts.length === 1 ? `Part ${parts[0]}` : `Parts ${parts.join(', ')}`);

/** Nom d'une séance passée (historique) : « Test ciblé » pour un mini-examen sur quelques parties. */
export function attemptName(i18n: { t: (key: TextKey) => string }, kind: SessionKind, ref: string | null): string {
  const targeted = kind === 'mini' ? targetedParts(ref) : null;
  return targeted ? `${i18n.t('toeic.kind.targeted')} · ${partsLabel(targeted)}` : i18n.t(kindName(kind));
}

/** Lien de départ d'une étape du plan ou d'une recommandation. */
export function startLink(kind: SessionKind, ref: string | null): { path: string[]; query?: Record<string, string> } {
  switch (kind) {
    case 'lesson': return { path: ['/toeic/lecon', ref ?? ''] };
    case 'practice': return { path: ['/toeic/pratiquer'], query: ref ? { ref } : undefined };
    case 'review': return { path: ['/toeic/pratiquer'], query: { ref: 'review' } };
    case 'mock': return { path: ['/toeic/se-tester'], query: ref ? { type: 'mock', mock: ref } : { type: 'mock' } };
    case 'mini': return { path: ['/toeic/se-tester'], query: { type: 'mini' } };
    default: return { path: ['/toeic/diagnostic'] };
  }
}
