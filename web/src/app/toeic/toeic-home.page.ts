import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import {
  CourseView, ExamProfile, LessonSummary, Overview, PlanStep, ToeicService, kindName, partName, skillName, startLink, tk, scrollTop } from './toeic';
import { ToeicBarComponent, ToeicNavComponent, ToeicScoreComponent, ToeicTrendComponent } from './toeic-ui';

const KIND_ICON: Record<string, string> = {
  placement: 'question', lesson: 'book', check: 'check', practice: 'target', review: 'repeat', mini: 'clock', mock: 'trophy',
};

/** Objectif de l'apprenant : score visé, date d'examen, minutes par jour. */
@Component({
  selector: 'app-toeic-goal',
  imports: [FormsModule],
  template: `
    <form class="tx-goal" (ngSubmit)="save()">
      <fieldset>
        <legend>{{ i18n.t('toeic.goal.target') }}</legend>
        <div class="tx-chips">
          @for (s of scores; track s) {
            <button type="button" class="chip" [class.selected]="target() === s" [attr.aria-pressed]="target() === s" (click)="target.set(s)">{{ s }}</button>
          }
          <label class="tx-inline">
            <span class="sr-only">{{ i18n.t('toeic.goal.custom') }}</span>
            <input type="number" min="10" max="990" step="5" inputmode="numeric" [placeholder]="i18n.t('toeic.goal.custom')"
                   [ngModel]="custom()" (ngModelChange)="setCustom($event)" name="custom" />
          </label>
        </div>
        <p class="muted small">{{ i18n.t('toeic.goal.targetHint') }}</p>
      </fieldset>
      <label>
        {{ i18n.t('toeic.goal.date') }}
        <input type="date" name="date" [min]="today" [ngModel]="date()" (ngModelChange)="date.set($event || null)" />
        <span class="muted small">{{ i18n.t('toeic.goal.dateHint') }}</span>
      </label>
      <fieldset>
        <legend>{{ i18n.t('toeic.goal.minutes') }}</legend>
        <div class="tx-chips">
          @for (m of minuteChoices; track m) {
            <button type="button" class="chip" [class.selected]="minutes() === m" [attr.aria-pressed]="minutes() === m" (click)="minutes.set(m)">{{ i18n.t('toeic.minutes', { n: m }) }}</button>
          }
        </div>
      </fieldset>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      <div class="tx-row-actions">
        <button type="submit" class="primary" [disabled]="saving()">{{ i18n.t('toeic.goal.save') }}</button>
        @if (profile()) { <button type="button" class="secondary" (click)="cancel.emit()">{{ i18n.t('toeic.cancel') }}</button> }
      </div>
    </form>
  `,
})
export class ToeicGoalComponent implements OnInit {
  profile = input<ExamProfile | null>(null);
  saved = output<ExamProfile>();
  cancel = output<void>();
  private api = inject(ToeicService);
  i18n = inject(I18n);
  readonly scores = [550, 650, 750, 850, 945];
  readonly minuteChoices = [10, 20, 30, 45, 60];
  readonly today = new Date().toISOString().slice(0, 10);
  target = signal<number | null>(750);
  custom = signal<number | null>(null);
  date = signal<string | null>(null);
  minutes = signal(20);
  saving = signal(false);
  error = signal<string | null>(null);

  ngOnInit() {
    const p = this.profile();
    if (!p) return;
    this.target.set(p.targetScore);
    if (p.targetScore && !this.scores.includes(p.targetScore)) this.custom.set(p.targetScore);
    this.date.set(p.examDate);
    this.minutes.set(p.minutesPerDay);
  }

  setCustom(v: number | null) {
    this.custom.set(v);
    if (v) this.target.set(Number(v));
  }

  async save() {
    this.saving.set(true);
    this.error.set(null);
    try {
      this.saved.emit(await this.api.saveProfile({ targetScore: this.target(), examDate: this.date(), minutesPerDay: this.minutes() }));
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.saving.set(false);
    }
  }
}

/**
 * Accueil du TOEIC. Première visite : objectif puis test de positionnement. Ensuite, tableau de bord : plan du jour,
 * estimation indicative et écart au score visé, maîtrise des 7 parties, erreurs récurrentes, révisions, parcours.
 */
@Component({
  selector: 'app-toeic-home',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicGoalComponent, ToeicBarComponent, ToeicScoreComponent, ToeicTrendComponent],
  template: `
    <header class="tx-head page-head">
      <h1>TOEIC <em>L&amp;R</em></h1>
      <p class="page-sub">{{ i18n.t('toeic.home.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (data(); as d) {
      @if (!d.profile || editing()) {
        <section class="card tx-section tx-welcome">
          @if (!d.profile) {
            <h2>{{ i18n.t('toeic.home.welcome') }}</h2>
            <p>{{ i18n.t('toeic.home.welcomeText') }}</p>
          } @else { <h2>{{ i18n.t('toeic.goal.title') }}</h2> }
          <app-toeic-goal [profile]="d.profile" (saved)="onSaved($event)" (cancel)="editing.set(false)" />
        </section>
      } @else {
        @if (d.resume; as r) {
          <a class="tx-resume" [routerLink]="['/toeic/seance', r.id]">
            <app-icon [name]="icon(r.kind)" />
            <span><strong>{{ i18n.t('toeic.home.resume') }}</strong> {{ i18n.t(kindName(r.kind)) }} · {{ i18n.t('toeic.home.resumeProgress', { done: r.answered, total: r.questions }) }}</span>
            <span class="go">{{ i18n.t('toeic.home.continue') }} →</span>
          </a>
        }

        <div class="tx-dash">
          <section class="card tx-today">
            <h2>{{ i18n.t('toeic.home.today') }}</h2>
            @if (!d.placementDone) { <p>{{ i18n.t('toeic.home.placementFirst') }}</p> }
            <ol class="tx-plan">
              @for (s of d.plan; track $index) {
                <li>
                  <a [routerLink]="link(s).path" [queryParams]="link(s).query" class="tx-plan-step" [attr.data-kind]="s.kind">
                    <span class="tx-plan-icon" aria-hidden="true"><app-icon [name]="icon(s.kind)" /></span>
                    <span class="tx-plan-text">
                      <strong>{{ stepTitle(s) }}</strong>
                      <small class="muted">{{ i18n.t(tk('toeic.reason.' + s.reason)) }}</small>
                    </span>
                    <span class="tx-plan-min">{{ i18n.t('toeic.minutes', { n: s.minutes }) }}</span>
                  </a>
                </li>
              }
            </ol>
            <p class="muted small">{{ i18n.t('toeic.home.budget', { n: d.profile.minutesPerDay }) }}
              · <button type="button" class="link" (click)="editing.set(true)">{{ i18n.t('toeic.home.editGoal') }}</button></p>
          </section>

          <section class="card tx-estimate">
            <h2>{{ i18n.t('toeic.home.estimate') }}</h2>
            @if (d.estimate) {
              <app-tx-score [range]="d.estimate" [max]="990" [big]="true" />
              <p class="muted small">{{ i18n.t('toeic.home.estimateFrom', { kind: i18n.t(kindName(d.estimateKind ?? 'placement')), date: day(d.estimateAt) }) }}</p>
            } @else { <p class="muted">{{ i18n.t('toeic.home.noEstimate') }}</p> }
            @if (d.profile.targetScore) {
              <p class="tx-target"><span>{{ i18n.t('toeic.home.target', { n: d.profile.targetScore }) }}</span>
                @if (d.gap !== null) { <strong [class.ok]="d.gap <= 0">{{ d.gap <= 0 ? i18n.t('toeic.home.reached') : i18n.t('toeic.home.gap', { n: d.gap }) }}</strong> }</p>
            }
            @if (d.profile.daysLeft !== null) { <p class="tx-days">{{ i18n.plural('toeic.home.daysLeft', d.profile.daysLeft) }}</p> }
            <app-tx-trend [points]="trendTotals()" [target]="d.profile.targetScore" [label]="i18n.t('toeic.home.trend')" />
            <p class="tx-disclaimer">{{ i18n.t('toeic.home.estimateNote') }}</p>
          </section>
        </div>

        <div class="tx-dash">
          <section class="card tx-section">
            <div class="tx-section-head"><h2>{{ i18n.t('toeic.home.parts') }}</h2><a routerLink="/toeic/statistiques" class="link small">{{ i18n.t('toeic.home.details') }}</a></div>
            <ul class="tx-rows">
              @for (p of d.parts; track p.key) {
                <li>
                  <a class="tx-row-link" routerLink="/toeic/entrainement" [queryParams]="{ ref: p.key }">
                    <span><b>Part {{ partNumber(p.key) }}</b> <small class="muted">{{ i18n.t(partName(partNumber(p.key))) }}</small></span>
                    <app-tx-bar [value]="p.percent" [weak]="p.weak" [label]="'Part ' + partNumber(p.key)" />
                    <span class="tx-num-cell">{{ p.percent === null ? '—' : p.percent + ' %' }}</span>
                  </a>
                </li>
              }
            </ul>
            <p class="muted small">{{ i18n.t('toeic.home.masteryNote') }}</p>
          </section>

          <section class="card tx-section">
            <h2>{{ i18n.t('toeic.home.errors') }}</h2>
            @if (d.errors.length) {
              <ul class="tx-errors">
                @for (e of d.errors.slice(0, 5); track e.skill) {
                  <li><a routerLink="/toeic/entrainement" [queryParams]="{ ref: 'skill:' + e.skill }">
                    <span>{{ i18n.t(skillName(e.skill)) }}</span><small class="muted">{{ i18n.t('toeic.home.wrongOf', { wrong: e.wrong, total: e.total }) }}</small></a></li>
                }
              </ul>
            } @else { <p class="muted">{{ i18n.t('toeic.home.noErrors') }}</p> }
            <a routerLink="/toeic/revision" class="tx-review-cta" [class.due]="d.reviewsDue > 0">
              <app-icon name="repeat" />
              <span>{{ d.reviewsDue ? i18n.plural('toeic.home.reviewsDue', d.reviewsDue) : i18n.t('toeic.home.noReviews') }}</span>
            </a>
          </section>
        </div>

        <div class="tx-dash">
          <section class="card tx-section">
            <div class="tx-section-head"><h2>{{ i18n.t('toeic.home.course') }}</h2><a routerLink="/toeic/parcours" class="link small">{{ i18n.t('toeic.home.seeCourse') }}</a></div>
            <p>{{ i18n.t('toeic.home.lessons', { done: d.lessonsMastered, total: d.lessonsTotal }) }}</p>
            <span class="tx-bar wide" aria-hidden="true"><i [style.width.%]="d.lessonsTotal ? 100 * d.lessonsMastered / d.lessonsTotal : 0"></i></span>
            @if (nextLesson(); as l) {
              <a class="tx-next-lesson" [routerLink]="['/toeic/lecon', l.id]">
                <small class="eyebrow">{{ i18n.t('toeic.home.nextLesson') }}</small>
                <strong>{{ l.title }}</strong>
                <span class="muted small">{{ l.objective }}</span>
              </a>
            }
          </section>

          <section class="card tx-section">
            <h2>{{ i18n.t('toeic.home.recent') }}</h2>
            @if (d.recent.length) {
              <ul class="tx-recent">
                @for (r of d.recent.slice(0, 6); track r.id) {
                  <li><a [routerLink]="['/toeic/resultat', r.id]">
                    <app-icon [name]="icon(r.kind)" [size]="16" />
                    <span>{{ i18n.t(kindName(r.kind)) }}</span>
                    <small class="muted">{{ day(r.submittedAt) }}</small>
                    <b>{{ r.correct }}/{{ r.total }}</b></a></li>
                }
              </ul>
            } @else { <p class="muted">{{ i18n.t('toeic.home.noRecent') }}</p> }
          </section>
        </div>
      }
      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    } @else if (!error()) {
      <div class="tx-dash" aria-hidden="true"><div class="card skeleton tx-skel"></div><div class="card skeleton tx-skel"></div></div>
    }
  `,
})
export class ToeicHomePage implements OnInit {
  private api = inject(ToeicService);
  private router = inject(Router);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly kindName = kindName;
  protected readonly partName = partName;
  protected readonly skillName = skillName;

  data = signal<Overview | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);
  editing = signal(false);

  trendTotals = computed(() => (this.data()?.trend ?? []).map(t => t.total).filter((t): t is number => t !== null));
  lessons = computed(() => {
    const map = new Map<string, LessonSummary>();
    for (const m of this.course()?.modules ?? []) for (const c of m.chapters) for (const l of c.lessons) map.set(l.id, l);
    return map;
  });
  nextLesson = computed(() => (this.data()?.nextLesson ? this.lessons().get(this.data()!.nextLesson!) ?? null : null));

  async ngOnInit() {
    scrollTop();
    try {
      const [overview, course] = await Promise.all([this.api.overview(), this.api.course().catch(() => null)]);
      this.data.set(overview);
      this.course.set(course);
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  async onSaved(profile: ExamProfile) {
    const first = !this.data()?.profile;
    this.editing.set(false);
    this.data.update(d => (d ? { ...d, profile } : d));
    try { this.data.set(await this.api.overview()); } catch { /* le tableau de bord reste affiché */ }
    if (first && !this.data()?.placementDone) this.router.navigate(['/toeic/diagnostic']);
  }

  icon = (kind: string) => KIND_ICON[kind] ?? 'target';
  link = (s: PlanStep) => startLink(s.kind, s.ref);
  partNumber = (key: string) => Number(key.split(':')[1]);
  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');

  stepTitle(s: PlanStep): string {
    if (s.kind === 'lesson' && s.ref) return this.lessons().get(s.ref)?.title ?? this.i18n.t(kindName('lesson'));
    if (s.kind === 'practice' && s.ref?.startsWith('skill:')) return this.i18n.t('toeic.plan.practiceSkill', { skill: this.i18n.t(skillName(s.ref.slice(6))) });
    if (s.kind === 'practice' && s.ref?.startsWith('part:')) return this.i18n.t('toeic.plan.practicePart', { n: s.ref.slice(5) });
    return this.i18n.t(tk('toeic.plan.' + s.kind));
  }
}
