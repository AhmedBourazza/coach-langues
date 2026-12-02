import { Component, OnDestroy, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent, SCENE_ICON } from '../core/icon.component';
import { apiError } from '../core/models';
import { PathService, QuizResult, UnitDetail } from '../core/path';
import { SpeechService } from '../core/speech.service';
import { ExercisesComponent } from './exercises.component';

type Step = 'discover' | 'practice' | 'scene' | 'review' | 'validate';

/** Une unité du parcours en 5 étapes : découvrir, s'exercer, jouer la scène, réviser, valider. */
@Component({
  selector: 'app-unit',
  imports: [RouterLink, IconComponent, ExercisesComponent],
  template: `
    <div class="un">
      <a routerLink="/parcours" class="back-link">{{ i18n.t('unit.back') }}</a>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (data(); as d) {
        <header class="un-head">
          <span class="un-icon"><app-icon [name]="icon()" [size]="28" /></span>
          <div>
            <span class="eyebrow">{{ i18n.t('path.level', { level: d.unit.level }) }} · {{ d.unit.order }}/8</span>
            <h1>{{ title() }}</h1>
            <p class="muted">{{ cando() }}</p>
          </div>
        </header>

        <nav class="un-steps" role="tablist">
          @for (s of steps; track s.id; let i = $index) {
            <button type="button" role="tab" [class.on]="step() === s.id" [class.done]="isDone(s.id)" [attr.aria-selected]="step() === s.id"
                    (click)="go(s.id)">
              <span class="n">@if (isDone(s.id)) { <app-icon name="check" [size]="14" /> } @else { {{ i + 1 }} }</span>
              <span class="l">{{ i18n.t(s.label) }}</span>
            </button>
          }
        </nav>

        @switch (step()) {
          @case ('discover') {
            <section class="un-panel">
              <h2>{{ i18n.t('unit.words') }}</h2>
              <ul class="un-words">
                @for (w of d.content.words; track w.term) {
                  <li>
                    <button type="button" class="nb-icon-btn" (click)="say(w.term)" [attr.aria-label]="i18n.t('vocab.listen', { term: w.term })"><app-icon name="volume" [size]="16" /></button>
                    <div>
                      <p><strong>{{ w.term }}</strong> <bdi class="muted">{{ w.translation }}</bdi></p>
                      <p class="ex">{{ w.example }}</p>
                    </div>
                  </li>
                }
              </ul>

              <div class="un-grammar">
                <span class="eyebrow">{{ i18n.t('unit.grammar') }}</span>
                <h3 dir="auto">{{ d.content.grammar.title }}</h3>
                <p dir="auto">{{ d.content.grammar.explanation }}</p>
                <ul>
                  @for (g of d.content.grammar.examples; track $index) {
                    <li><button type="button" class="nb-icon-btn" (click)="say(g.target)"><app-icon name="volume" [size]="15" /></button>
                      <span><strong>{{ g.target }}</strong> <bdi class="muted">{{ g.translation }}</bdi></span></li>
                  }
                </ul>
              </div>
              <button type="button" class="primary" [disabled]="busy()" (click)="lessonDone()">{{ i18n.t('unit.lessonDone') }}</button>
            </section>
          }

          @case ('practice') {
            <section class="un-panel">
              @if (practiceScore() === null) {
                <app-exercises [items]="d.content.exercises" mode="practice" [language]="language()" (finished)="practiceDone($event.score)" />
              } @else {
                <div class="un-result">
                  <span class="un-big">{{ practiceScore() }}%</span>
                  <p>{{ i18n.t('unit.practiceDone', { score: practiceScore()! }) }}</p>
                  <div class="row-actions">
                    <button type="button" class="secondary" (click)="practiceScore.set(null)">{{ i18n.t('unit.retry') }}</button>
                    <button type="button" class="primary" (click)="go('scene')">{{ i18n.t('unit.toScene') }}</button>
                  </div>
                </div>
              }
            </section>
          }

          @case ('scene') {
            <section class="un-panel">
              <p>{{ i18n.t('unit.sceneIntro') }}</p>
              <h3>{{ i18n.t('unit.missions') }}</h3>
              <ol class="un-missions">
                @for (m of d.content.missions; track $index) { <li dir="auto">{{ m }}</li> }
              </ol>
              @if (d.unit.steps.scene) { <p class="ok">{{ i18n.t('unit.sceneDone') }}</p> }
              <div class="row-actions">
                <button type="button" class="primary" [disabled]="busy()" (click)="playScene()">
                  @if (busy()) { <span class="spinner" aria-hidden="true"></span> } {{ i18n.t('unit.playScene') }}
                </button>
                @if (d.unit.steps.scene) { <button type="button" class="secondary" (click)="go('review')">{{ i18n.t('unit.next') }}</button> }
              </div>
            </section>
          }

          @case ('review') {
            <section class="un-panel">
              <p>{{ i18n.t('unit.reviewIntro') }}</p>
              <div class="row-actions">
                <a class="secondary" routerLink="/vocabulaire">{{ i18n.t('unit.reviewNow') }}</a>
                <button type="button" class="primary" (click)="go('validate')">{{ i18n.t('unit.toQuiz') }}</button>
              </div>
            </section>
          }

          @case ('validate') {
            <section class="un-panel">
              @if (quizResult(); as r) {
                <div class="un-result" [class.pass]="r.passed">
                  <span class="un-big">{{ r.score }}%</span>
                  <p><strong>{{ r.passed ? i18n.t('unit.passed') : i18n.t('unit.failed') }}</strong></p>
                  <div class="row-actions">
                    @if (r.passed && r.nextUnitId) {
                      <a class="primary" [routerLink]="['/parcours', r.nextUnitId]">{{ i18n.t('unit.nextUnit') }}</a>
                      <a class="secondary" routerLink="/parcours">{{ i18n.t('unit.backToPath') }}</a>
                    } @else if (r.passed) {
                      <a class="primary" routerLink="/parcours">{{ i18n.t('unit.backToPath') }}</a>
                    } @else {
                      <button type="button" class="primary" (click)="restartQuiz()">{{ i18n.t('unit.retryQuiz') }}</button>
                      <button type="button" class="secondary" (click)="go('practice')">{{ i18n.t('step.practice') }}</button>
                    }
                  </div>
                </div>
              } @else if (quizStarted()) {
                <app-exercises [items]="d.content.quiz" mode="quiz" [language]="language()" (finished)="submitQuiz($event.answers)" />
              } @else {
                <p>{{ i18n.t('unit.quizIntro', { n: d.content.quiz.length }) }}</p>
                <button type="button" class="primary" (click)="quizStarted.set(true)">{{ i18n.t('unit.startQuiz') }}</button>
              }
            </section>
          }
        }
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true">
          <span class="spinner" aria-hidden="true"></span>
          <p class="muted">{{ i18n.t('unit.preparing') }}</p>
          <div class="skeleton sk-title"></div><div class="skeleton sk-line w-90"></div><div class="skeleton sk-line w-70"></div>
        </div>
      }
    </div>
  `,
})
export class UnitPage implements OnDestroy {
  private service = inject(PathService);
  private api = inject(ApiService);
  private router = inject(Router);
  private auth = inject(AuthService);
  private speech = inject(SpeechService);
  i18n = inject(I18n);

  id = input.required<string>();
  data = signal<UnitDetail | null>(null);
  error = signal<string | null>(null);
  step = signal<Step>('discover');
  busy = signal(false);
  practiceScore = signal<number | null>(null);
  quizStarted = signal(false);
  quizResult = signal<QuizResult | null>(null);

  steps: { id: Step; label: TextKey }[] = [
    { id: 'discover', label: 'step.discover' }, { id: 'practice', label: 'step.practice' },
    { id: 'scene', label: 'step.scene' }, { id: 'review', label: 'step.review' }, { id: 'validate', label: 'step.validate' },
  ];

  title = computed(() => { const u = this.data()?.unit; return u ? this.i18n.t(`unitx.${u.slug}.title` as TextKey) : ''; });
  cando = computed(() => { const u = this.data()?.unit; return u ? this.i18n.t(`unitx.${u.slug}.cando` as TextKey) : ''; });
  icon = computed(() => SCENE_ICON[this.data()?.unit.scenarioSlug ?? ''] ?? 'route');
  language = computed(() => this.auth.profile()?.targetLanguage ?? 'en');

  constructor() {
    // Recharge quand on passe d'une unité à la suivante (même composant, autre identifiant).
    effect(() => { const id = Number(this.id()); queueMicrotask(() => this.load(id)); });
  }

  ngOnDestroy() { this.speech.stopSpeaking(); }

  private async load(id: number) {
    this.data.set(null);
    this.error.set(null);
    this.quizResult.set(null);
    this.quizStarted.set(false);
    this.practiceScore.set(null);
    try {
      const d = await this.service.unit(id);
      this.data.set(d);
      // Reprend là où l'apprenant s'était arrêté.
      const s = d.unit.steps;
      this.step.set(!s.lesson ? 'discover' : s.practice === null ? 'practice' : !s.scene ? 'scene' : d.unit.status === 'done' ? 'discover' : 'validate');
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  isDone(step: Step) {
    const d = this.data();
    if (!d) return false;
    const s = d.unit.steps;
    return { discover: s.lesson, practice: s.practice !== null, scene: s.scene, review: s.lesson, validate: d.unit.status === 'done' }[step];
  }

  go(step: Step) { this.step.set(step); }

  say(text: string) { this.speech.speak(text, this.language(), this.auth.profile()?.level); }

  async lessonDone() {
    const d = this.data();
    if (!d) return;
    this.busy.set(true);
    try {
      const steps = await this.service.lessonDone(d.unit.id);
      this.data.set({ ...d, unit: { ...d.unit, steps } });
      this.go('practice');
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.busy.set(false); }
  }

  async practiceDone(score: number) {
    this.practiceScore.set(score);
    const d = this.data();
    if (!d) return;
    try {
      const steps = await this.service.practice(d.unit.id, score);
      this.data.set({ ...d, unit: { ...d.unit, steps } });
    } catch { /* le score reste affiché */ }
  }

  async playScene() {
    const d = this.data();
    if (!d) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const session = await this.api.startSession(d.scenarioId, d.unit.id);
      this.router.navigate(['/scene', session.id], { state: { justStarted: true } });
    } catch (e) {
      this.error.set(apiError(e));
      this.busy.set(false);
    }
  }

  restartQuiz() {
    this.quizResult.set(null);
    this.quizStarted.set(false);
    queueMicrotask(() => this.quizStarted.set(true));
  }

  async submitQuiz(answers: (string | null)[]) {
    const d = this.data();
    if (!d) return;
    try {
      const r = await this.service.quiz(d.unit.id, answers);
      this.quizResult.set(r);
      this.data.set({ ...d, unit: { ...d.unit, steps: r.steps, status: r.passed ? 'done' : d.unit.status } });
    } catch (e) { this.error.set(apiError(e)); }
  }
}
