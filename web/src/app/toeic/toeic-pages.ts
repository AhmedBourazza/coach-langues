import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CostComponent, CreditsService } from '../core/credits';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import {
  AttemptSummary, CourseView, GENERATED_PARTS, LessonSummary, MockView, Overview, PARTS, SKILLS, StartRequest, ToeicService, domainName, kindName,
  partName, skillName, tk, scrollTop } from './toeic';
import { ToeicPartArtComponent } from './toeic-art';
import { ToeicBarComponent, ToeicModeComponent, ToeicNavComponent, ToeicScoreComponent, ToeicTrendComponent } from './toeic-ui';

/** Démarre une séance puis ouvre l'écran de séance ; l'erreur éventuelle (rien à réviser…) reste affichée. */
abstract class Starter {
  protected api = inject(ToeicService);
  protected router = inject(Router);
  busy = signal(false);
  startError = signal<string | null>(null);

  constructor() {
    scrollTop();
  }

  async start(req: StartRequest) {
    this.busy.set(true);
    this.startError.set(null);
    try {
      const attempt = await this.api.start(req);
      this.router.navigate(['/toeic/seance', attempt.id]);
    } catch (e) {
      this.startError.set(apiError(e));
      this.busy.set(false);
    }
  }
}

const masteryOf = (o: Overview | null, key: string) => [...(o?.parts ?? []), ...(o?.skills ?? [])].find(m => m.key === key) ?? null;

// ---------- Apprendre ----------

/**
 * Les points sur lesquels les candidats travaillent d'abord : la nature des mots, les verbes et les liens logiques
 * (Parts 5 et 6), les questions en Wh- (Part 2), la lecture de documents (Part 7) et la gestion du temps.
 */
export const POPULAR_LESSONS = ['l-p5-forms', 'l-p5-verbs', 'l-p2-wh', 'l-p7-single', 'l-p5-links', 'l-time'];

@Component({
  selector: 'app-toeic-course',
  imports: [RouterLink, IconComponent, ToeicNavComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.course.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.course.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (popular().length) {
      <section class="tx-section">
        <h2>{{ i18n.t('toeic.course.popular') }}</h2>
        <p class="muted">{{ i18n.t('toeic.course.popularSub') }}</p>
        <ul class="tx-popular">
          @for (l of popular(); track l.id) {
            <li>
              <a [routerLink]="['/toeic/lecon', l.id]" class="tx-popular-card" [attr.data-status]="l.status">
                <span class="tx-popular-head">
                  @if (l.part) { <span class="tx-part-chip">Part {{ l.part }}</span> } @else { <span class="tx-part-chip">{{ i18n.t('toeic.course.strategy') }}</span> }
                  @if (l.status === 'mastered') { <app-icon name="check" [size]="16" /> }
                  <span class="sr-only">{{ i18n.t(tk('toeic.status.' + l.status)) }}</span>
                </span>
                <strong>{{ l.title }}</strong>
                <small class="muted">{{ l.objective }}</small>
                <small class="tx-popular-meta">{{ i18n.t('toeic.course.shape') }} · {{ i18n.t('toeic.minutes', { n: l.minutes }) }}@if (l.bestCheck !== null) { · {{ l.bestCheck }} % }</small>
              </a>
            </li>
          }
        </ul>
      </section>
      <h2 class="tx-all-title">{{ i18n.t('toeic.course.all') }}</h2>
    }
    @for (m of course()?.modules ?? []; track m.id) {
      <section class="card tx-module">
        <div class="tx-section-head">
          <div><h2>{{ m.title }}</h2><p class="muted small">{{ m.summary }}</p></div>
          <span class="tx-count">{{ i18n.t('toeic.course.mastered', { done: m.mastered, total: m.total }) }}</span>
        </div>
        @for (c of m.chapters; track c.id) {
          <h3 class="tx-chapter">{{ c.title }}</h3>
          <ol class="tx-lessons">
            @for (l of c.lessons; track l.id) {
              <li>
                <a [routerLink]="['/toeic/lecon', l.id]" class="tx-lesson-row" [class.next]="l.id === course()?.next" [attr.data-status]="l.status">
                  <span class="tx-lesson-state" aria-hidden="true">@if (l.status === 'mastered') { <app-icon name="check" [size]="16" /> }</span>
                  <span class="tx-lesson-text">
                    <strong>{{ l.title }}</strong>
                    <small class="muted">{{ l.objective }}</small>
                  </span>
                  <span class="tx-lesson-meta">
                    @if (l.id === course()?.next) { <span class="tx-next-tag">{{ i18n.t('toeic.course.next') }}</span> }
                    <span class="sr-only">{{ i18n.t(tk('toeic.status.' + l.status)) }}</span>
                    @if (l.bestCheck !== null) { <small>{{ l.bestCheck }} %</small> }
                    <small class="muted">{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</small>
                  </span>
                </a>
              </li>
            }
          </ol>
        }
      </section>
    } @empty { @if (!error()) { <p class="muted">{{ i18n.t('toeic.loading') }}</p> } }
  `,
})
export class ToeicCoursePage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);

  /** Les cours les plus demandés, dans l'ordre où on les conseille. */
  popular = computed(() => {
    const all = new Map<string, LessonSummary>();
    for (const m of this.course()?.modules ?? []) for (const c of m.chapters) for (const l of c.lessons) all.set(l.id, l);
    return POPULAR_LESSONS.map(id => all.get(id)).filter((l): l is LessonSummary => !!l);
  });

  async ngOnInit() {
    scrollTop();
    try { this.course.set(await this.api.course()); }
    catch (e) { this.error.set(apiError(e)); }
  }
}

// ---------- Entraînement ----------

@Component({
  selector: 'app-toeic-practice',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicBarComponent, ToeicModeComponent, CostComponent, ToeicPartArtComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.practice.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.practice.sub') }}</p>
    </header>
    <app-toeic-nav />

    <div class="tx-practice">
      <section class="tx-section">
        <div class="tx-section-head">
          <h2>{{ i18n.t('toeic.practice.byPart') }}</h2>
          <a routerLink="/toeic/examen" class="link small">{{ i18n.t('toeic.practice.howParts') }}</a>
        </div>
        <div role="radiogroup" [attr.aria-label]="i18n.t('toeic.practice.byPart')">
          <button type="button" role="radio" class="tx-pick tx-pick-mixed" [class.selected]="ref() === null" [attr.aria-checked]="ref() === null" (click)="ref.set(null)">
            <span class="tx-pick-icon" aria-hidden="true"><app-icon name="target" [size]="20" /></span>
            <span><strong>{{ i18n.t('toeic.practice.mixed') }}</strong><small class="muted">{{ i18n.t('toeic.practice.mixedHint') }}</small></span>
          </button>
          @for (g of groups; track g.section) {
            <h3 class="tx-chapter">{{ i18n.t(g.title) }}</h3>
            <div class="tx-part-picks">
              @for (p of g.parts; track p.part) {
                @let m = mastery('part:' + p.part);
                <button type="button" role="radio" class="tx-part-pick" [attr.data-section]="p.section" [class.selected]="ref() === 'part:' + p.part"
                        [attr.aria-checked]="ref() === 'part:' + p.part" (click)="ref.set('part:' + p.part)">
                  <app-tx-part-art [part]="p.part" />
                  <span class="tx-part-pick-text">
                    <strong><span class="tx-part-chip">Part {{ p.part }}</span> {{ i18n.t(partName(p.part)) }}</strong>
                    <small class="muted">{{ i18n.t(tk('toeic.practice.partHint.' + p.part)) }}</small>
                    <small class="tx-count">{{ i18n.t('toeic.practice.examCount', { n: p.questions }) }}</small>
                  </span>
                  <app-tx-bar [value]="m?.percent ?? null" [weak]="m?.weak ?? false" [label]="'Part ' + p.part" />
                </button>
              }
            </div>
          }
        </div>
      </section>

      <details class="tx-section tx-skills-box" [open]="ref()?.startsWith('skill:')">
        <summary>{{ i18n.t('toeic.practice.skillsToggle') }}</summary>
        @for (d of domains; track d) {
          <h3 class="tx-chapter">{{ i18n.t(domainName(d)) }}</h3>
          <div class="tx-chips">
            @for (s of skillsOf(d); track s.code) {
              @let m = mastery('skill:' + s.code);
              <button type="button" class="chip" [class.selected]="ref() === 'skill:' + s.code" [attr.aria-pressed]="ref() === 'skill:' + s.code" [class.weak]="m?.weak" (click)="ref.set('skill:' + s.code)">
                {{ i18n.t(skillName(s.code)) }}@if (m?.percent !== null && m?.percent !== undefined) { <span class="muted"> {{ m!.percent }} %</span> }
              </button>
            }
          </div>
        }
      </details>

      <section class="card tx-section tx-launch" id="tx-launch">
        <app-toeic-mode mode="practice" [detail]="selectionLabel()" />
        <fieldset>
          <legend>{{ i18n.t('toeic.practice.count') }}</legend>
          <div class="tx-chips">
            @for (n of counts; track n) { <button type="button" class="chip" [class.selected]="count() === n" [attr.aria-pressed]="count() === n" (click)="count.set(n)">{{ n }}</button> }
          </div>
        </fieldset>
        @if (canTime()) {
          <label class="tx-check"><input type="checkbox" [checked]="timed()" (change)="timed.set($any($event.target).checked)" /> {{ i18n.t('toeic.practice.timed') }}</label>
          <p class="muted small">{{ timed() ? i18n.t('toeic.practice.timedHint') : i18n.t('toeic.practice.untimedHint') }}</p>
        } @else { <p class="muted small">{{ i18n.t('toeic.practice.untimedHint') }}</p> }
        @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
        <button type="button" class="primary" (click)="go()" [disabled]="busy()"><app-icon name="target" [size]="18" /> {{ i18n.t('toeic.practice.start') }}</button>

        @if (generatePart(); as gp) {
          <div class="tx-generate">
            <p class="small"><strong>{{ i18n.t('toeic.practice.freshTitle') }}</strong> {{ i18n.t('toeic.practice.freshText') }}</p>
            <button type="button" class="secondary" (click)="generate(gp)" [disabled]="generating()">
              <app-icon name="sparkles" [size]="16" /> {{ generating() ? i18n.t('toeic.practice.generating') : i18n.t('toeic.practice.generate', { n: gp }) }}
              <app-cost action="exam_generate" />
            </button>
            @if (generated()) { <p class="small" role="status">{{ generated() }}</p> }
            @if (generateError()) { <p class="error small" role="alert">{{ generateError() }}</p> }
          </div>
        }
      </section>
    </div>
  `,
})
export class ToeicPracticePage extends Starter implements OnInit {
  private route = inject(ActivatedRoute);
  private credits = inject(CreditsService);
  i18n = inject(I18n);
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly domainName = domainName;
  protected readonly tk = tk;
  readonly groups = [
    { section: 'listening', title: tk('toeic.practice.listeningParts'), parts: PARTS.filter(p => p.section === 'listening') },
    { section: 'reading', title: tk('toeic.practice.readingParts'), parts: PARTS.filter(p => p.section === 'reading') },
  ];
  readonly domains = ['listening', 'grammar', 'vocabulary', 'reading'] as const;
  readonly counts = [5, 10, 20];

  overview = signal<Overview | null>(null);
  ref = signal<string | null>(null);
  count = signal(10);
  timed = signal(false);
  generating = signal(false);
  generated = signal<string | null>(null);
  generateError = signal<string | null>(null);

  /** Parties touchées par la sélection. */
  selectedParts = computed(() => {
    const r = this.ref();
    if (r?.startsWith('part:')) return [Number(r.slice(5))];
    if (r?.startsWith('skill:')) return SKILLS.find(s => s.code === r.slice(6))?.parts ?? [];
    return [];
  });
  canTime = computed(() => this.selectedParts().some(p => p >= 5));
  generatePart = computed(() => {
    const parts = this.selectedParts();
    return parts.length === 1 && GENERATED_PARTS.includes(parts[0]) ? parts[0] : null;
  });
  selectionLabel = computed(() => {
    const r = this.ref();
    if (!r) return this.i18n.t('toeic.practice.mixed');
    return r.startsWith('part:') ? `Part ${r.slice(5)} · ${this.i18n.t(partName(Number(r.slice(5))))}` : this.i18n.t(skillName(r.slice(6)));
  });

  async ngOnInit() {
    const ref = this.route.snapshot.queryParamMap.get('ref');
    if (ref && (/^part:[1-7]$/.test(ref) || SKILLS.some(s => `skill:${s.code}` === ref))) this.ref.set(ref);
    this.credits.refresh();
    try { this.overview.set(await this.api.overview()); } catch { /* la maîtrise s'affichera plus tard */ }
  }

  mastery = (key: string) => masteryOf(this.overview(), key);
  skillsOf = (domain: string) => SKILLS.filter(s => s.domain === domain);

  go() {
    this.start({ kind: 'practice', ref: this.ref(), count: this.count(), timed: this.canTime() && this.timed() });
  }

  async generate(part: number) {
    this.generating.set(true);
    this.generated.set(null);
    this.generateError.set(null);
    try {
      const r = await this.api.generate(part);
      this.generated.set(r.spent
        ? this.i18n.t('toeic.practice.generated', { n: r.generated })
        : this.i18n.t('toeic.practice.stillFresh', { n: r.available }));
      this.credits.refreshSoon();
    } catch (e) {
      this.generateError.set(apiError(e));
      this.credits.refreshSoon();
    } finally {
      this.generating.set(false);
    }
  }
}

// ---------- Révision ----------

@Component({
  selector: 'app-toeic-review',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicModeComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.review.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.review.sub') }}</p>
    </header>
    <app-toeic-nav />
    <section class="card tx-section tx-launch">
      <app-toeic-mode mode="review" />
      @if (overview(); as o) {
        <p class="tx-big">{{ o.reviewsDue }} <small class="muted">{{ i18n.t('toeic.review.due') }}</small></p>
        <p class="muted">{{ i18n.t('toeic.review.total', { n: o.reviewsTotal }) }}</p>
      }
      <p>{{ i18n.t('toeic.review.how') }}</p>
      <ol class="tx-boxes" [attr.aria-label]="i18n.t('toeic.review.boxes')">
        @for (d of [1, 3, 7, 14, 30]; track d; let i = $index) { <li><b>{{ i + 1 }}</b><small>{{ i18n.plural('toeic.review.days', d) }}</small></li> }
      </ol>
      @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
      @if (overview()?.reviewsDue === 0) {
        <p class="tx-note">{{ i18n.t('toeic.review.nothingDue') }}</p>
        <a routerLink="/toeic/entrainement" class="primary"><app-icon name="cards" [size]="18" /> {{ i18n.t('toeic.nav.practice') }}</a>
      } @else {
        <button type="button" class="primary" (click)="start({ kind: 'review' })" [disabled]="busy()"><app-icon name="repeat" [size]="18" /> {{ i18n.t('toeic.review.start') }}</button>
      }
    </section>
  `,
})
export class ToeicReviewPage extends Starter implements OnInit {
  i18n = inject(I18n);
  overview = signal<Overview | null>(null);

  async ngOnInit() {
    try { this.overview.set(await this.api.overview()); } catch { /* le bouton reste utilisable */ }
  }
}

// ---------- S'évaluer : diagnostic, mini-examen, examens blancs ----------

@Component({
  selector: 'app-toeic-exams',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicModeComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.exams.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.exams.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
    <p class="tx-guide-note tx-exams-note">
      <app-icon name="volume" [size]="18" />
      <span>{{ i18n.t('toeic.exams.asOnDay') }} <a routerLink="/toeic/examen" class="link">{{ i18n.t('toeic.exams.guideLink') }}</a></span>
    </p>

    <div class="tx-exam-grid">
      @for (m of mocks(); track m.id; let i = $index) {
        <article class="tx-exam-card" data-mode="mock" [class.focus]="focus() === m.id">
          <app-toeic-mode mode="mock" />
          <h2>{{ i18n.t('toeic.exams.mock', { n: i + 1 }) }}</h2>
          <p class="muted">{{ i18n.t('toeic.exams.mockMeta', { n: m.questions }) }}</p>
          @if (m.last; as l) { <p class="small">{{ i18n.t('toeic.exams.last', { score: l.correct + '/' + l.total, date: day(l.submittedAt) }) }} · <a [routerLink]="['/toeic/resultat', l.id]" class="link">{{ i18n.t('toeic.exams.seeResult') }}</a></p> }
          @if (m.open; as o) {
            <a class="primary" [routerLink]="['/toeic/seance', o.id]">{{ i18n.t('toeic.exams.resume', { done: o.answered, total: o.questions }) }}</a>
          } @else if (rulesFor() === m.id) {
            <div class="tx-rules-box">
              <h3>{{ i18n.t('toeic.exams.rules') }}</h3>
              <ul class="tx-rules">
                <li>{{ i18n.t('toeic.exams.rule.listening') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.reading') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.directions') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.answerAll') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.resume') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.score') }}</li>
              </ul>
              <div class="tx-row-actions">
                <button type="button" class="primary" (click)="start({ kind: 'mock', ref: m.id })" [disabled]="busy()">{{ i18n.t('toeic.exams.begin') }}</button>
                <button type="button" class="secondary" (click)="rulesFor.set(null)">{{ i18n.t('toeic.cancel') }}</button>
              </div>
            </div>
          } @else {
            <button type="button" class="primary" (click)="rulesFor.set(m.id)">{{ m.last ? i18n.t('toeic.exams.retake') : i18n.t('toeic.exams.take') }}</button>
          }
        </article>
      }

      <article class="tx-exam-card" data-mode="assess" [class.focus]="focus() === 'mini'">
        <app-toeic-mode mode="assess" />
        <h2>{{ i18n.t('toeic.kind.mini') }}</h2>
        <p class="muted">{{ i18n.t('toeic.exams.miniMeta') }}</p>
        <p class="small">{{ i18n.t('toeic.exams.miniText') }}</p>
        <button type="button" class="primary" (click)="start({ kind: 'mini' })" [disabled]="busy()"><app-icon name="clock" [size]="18" /> {{ i18n.t('toeic.exams.miniGo') }}</button>
      </article>

      <article class="tx-exam-card" data-mode="assess">
        <app-toeic-mode mode="assess" />
        <h2>{{ i18n.t('toeic.kind.placement') }}</h2>
        <p class="muted">{{ i18n.t('toeic.exams.placementMeta') }}</p>
        <a class="secondary" routerLink="/toeic/diagnostic">{{ i18n.t('toeic.exams.placementGo') }}</a>
      </article>
    </div>
    <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
  `,
})
export class ToeicExamsPage extends Starter implements OnInit {
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  mocks = signal<MockView[]>([]);
  rulesFor = signal<string | null>(null);
  focus = signal<string | null>(null);

  async ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    this.focus.set(q.get('mini') ? 'mini' : q.get('mock'));
    try {
      this.mocks.set(await this.api.mocks());
      if (q.get('mock')) this.rulesFor.set(q.get('mock'));
    } catch (e) { this.startError.set(apiError(e)); }
  }

  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
}

// ---------- Test de positionnement ----------

@Component({
  selector: 'app-toeic-placement',
  imports: [IconComponent, ToeicNavComponent, ToeicModeComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.kind.placement') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.placement.sub') }}</p>
    </header>
    <app-toeic-nav />
    <section class="card tx-section tx-launch">
      <app-toeic-mode mode="assess" />
      <ul class="tx-rules">
        <li>{{ i18n.t('toeic.placement.what') }}</li>
        <li>{{ i18n.t('toeic.session.rule.once') }}</li>
        <li>{{ i18n.t('toeic.placement.noFeedback') }}</li>
        <li>{{ i18n.t('toeic.placement.result') }}</li>
      </ul>
      <p class="muted small">{{ i18n.t('toeic.session.headphones') }}</p>
      @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
      <button type="button" class="primary" (click)="start({ kind: 'placement' })" [disabled]="busy()"><app-icon name="question" [size]="18" /> {{ i18n.t('toeic.placement.go') }}</button>
    </section>
  `,
})
export class ToeicPlacementPage extends Starter {
  i18n = inject(I18n);
}

// ---------- Statistiques ----------

@Component({
  selector: 'app-toeic-stats',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicBarComponent, ToeicScoreComponent, ToeicTrendComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.stats.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.stats.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (o(); as d) {
      <dl class="tx-kpis">
        <div><dt>{{ i18n.t('toeic.stats.answers') }}</dt><dd>{{ d.stats.answers }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.success') }}</dt><dd>{{ d.stats.successRate === null ? '—' : d.stats.successRate + ' %' }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.days') }}</dt><dd>{{ d.stats.activeDays }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.minutes') }}</dt><dd>{{ d.stats.studyMinutes }}</dd></div>
      </dl>

      <div class="tx-dash">
        <section class="card tx-section">
          <h2>{{ i18n.t('toeic.home.parts') }}</h2>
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
              @for (e of d.errors.slice(0, 6); track e.skill) {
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
          <h2>{{ i18n.t('toeic.stats.trend') }}</h2>
          @if (d.trend.length) {
            <app-tx-trend [points]="series('total')" [target]="d.profile?.targetScore ?? null" [label]="i18n.t('toeic.home.trend')" />
            <ul class="tx-recent">
              @for (t of d.trend.slice().reverse().slice(0, 8); track t.id) {
                <li><a [routerLink]="['/toeic/resultat', t.id]"><span>{{ i18n.t(kindName(t.kind)) }}</span><small class="muted">{{ day(t.at) }}</small>
                  <b>L {{ t.listening ?? '—' }} · R {{ t.reading ?? '—' }}@if (t.total) { · {{ t.total }} }</b></a></li>
              }
            </ul>
          } @else { <p class="muted">{{ i18n.t('toeic.home.noEstimate') }}</p> }
          @if (d.estimate) { <p>{{ i18n.t('toeic.home.estimate') }} : <app-tx-score [range]="d.estimate" [max]="990" /></p> }
        </section>
        <section class="card tx-section">
          <h2>{{ i18n.t('toeic.stats.pace') }}</h2>
          <ul class="tx-rows">
            @for (p of d.stats.pace; track p.part) {
              <li><span><b>Part {{ p.part }}</b></span>
                <app-tx-bar [value]="p.averageSeconds === null ? null : paceBar(p.averageSeconds, p.targetSeconds)" [weak]="p.averageSeconds !== null && p.averageSeconds > p.targetSeconds * 1.15" [label]="'Part ' + p.part" />
                <span class="tx-num-cell">{{ p.averageSeconds === null ? '—' : p.averageSeconds + ' s' }} / {{ p.targetSeconds }} s</span></li>
            }
          </ul>
          <p class="muted small">{{ i18n.t('toeic.stats.paceNote') }}</p>
        </section>
      </div>

      <section class="card tx-section">
        <h2>{{ i18n.t('toeic.stats.skills') }}</h2>
        <div class="tx-skill-cols">
          @for (dm of domains; track dm) {
            <div>
              <h3 class="tx-chapter">{{ i18n.t(domainName(dm)) }}</h3>
              <ul class="tx-rows compact">
                @for (s of skillsOf(dm); track s.code) {
                  @let m = mastery('skill:' + s.code);
                  <li><a class="tx-row-link" routerLink="/toeic/entrainement" [queryParams]="{ ref: 'skill:' + s.code }">
                    <span>{{ i18n.t(skillName(s.code)) }}</span>
                    <app-tx-bar [value]="m?.percent ?? null" [weak]="m?.weak ?? false" [label]="i18n.t(skillName(s.code))" />
                    <span class="tx-num-cell">{{ m?.answers ? m!.correct + '/' + m!.answers : '—' }}</span></a></li>
                }
              </ul>
            </div>
          }
        </div>
        <p class="muted small">{{ i18n.t('toeic.home.masteryNote') }}</p>
      </section>

      <section class="card tx-section">
        <h2>{{ i18n.t('toeic.stats.history') }}</h2>
        @if (history().length) {
          <ul class="tx-recent">
            @for (h of history(); track h.id) {
              <li><a [routerLink]="['/toeic/resultat', h.id]"><span>{{ i18n.t(kindName(h.kind)) }}</span><small class="muted">{{ day(h.submittedAt) }}</small><b>{{ h.correct }}/{{ h.total }}</b></a></li>
            }
          </ul>
        } @else { <p class="muted">{{ i18n.t('toeic.home.noRecent') }}</p> }
      </section>
    }
  `,
})
export class ToeicStatsPage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly kindName = kindName;
  protected readonly skillName = skillName;
  protected readonly domainName = domainName;
  protected readonly partName = partName;
  readonly domains = ['listening', 'grammar', 'vocabulary', 'reading'] as const;
  o = signal<Overview | null>(null);
  partNumber = (key: string) => Number(key.split(':')[1]);
  history = signal<AttemptSummary[]>([]);
  error = signal<string | null>(null);

  async ngOnInit() {
    scrollTop();
    try {
      const [o, h] = await Promise.all([this.api.overview(), this.api.history()]);
      this.o.set(o);
      this.history.set(h);
    } catch (e) { this.error.set(apiError(e)); }
  }

  series = (k: 'total' | 'listening' | 'reading') => (this.o()?.trend ?? []).map(t => t[k]).filter((v): v is number => v !== null);
  mastery = (key: string) => masteryOf(this.o(), key);
  skillsOf = (domain: string) => SKILLS.filter(s => s.domain === domain);
  /** Rythme : 100 % = dans le temps conseillé ; la barre se vide quand on est plus lent. */
  paceBar = (avg: number, target: number) => Math.max(5, Math.min(100, Math.round((100 * target) / Math.max(1, avg))));
  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
}
