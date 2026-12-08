import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18n, registerTexts } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { GUIDE_AR, GUIDE_EN, GUIDE_FR, GuideKey } from '../core/i18n/toeic-guide';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { CourseView, GrammarTheme, LessonSummary, Overview, PARTS, ToeicService, partName, scrollTop, tk } from './toeic';
import { ToeicPartArtComponent } from './toeic-art';
import { ToeicBarComponent, ToeicTopComponent } from './toeic-ui';

// Ce qu'on voit, ce qu'on fait et l'astuce de chaque partie : les textes du format de l'examen.
registerTexts({ en: GUIDE_EN, fr: GUIDE_FR, ar: GUIDE_AR });

/** Leçons d'une partie (hors module de stratégie générale), dans l'ordre du parcours. */
const lessonsOfPart = (course: CourseView | null, part: number) =>
  (course?.modules ?? []).filter(m => m.id !== 'strategy').flatMap(m => m.chapters.flatMap(c => c.lessons)).filter(l => l.part === part);
const strategyLessons = (course: CourseView | null) =>
  (course?.modules ?? []).filter(m => m.id === 'strategy').flatMap(m => m.chapters.flatMap(c => c.lessons));

// ---------- Apprendre : choisir une partie ----------

/**
 * Apprendre : l'examen tel qu'il est, sept parties rangées en Listening et Reading. Une carte par partie (ce qu'on y
 * fait, l'avancement de ses leçons) ; au-dessus, la leçon à reprendre quand il y en a une ; au pied, la méthode
 * générale (le format de l'examen, la gestion du temps).
 */
@Component({
  selector: 'app-toeic-learn',
  imports: [RouterLink, IconComponent, ToeicTopComponent, ToeicBarComponent, ToeicPartArtComponent],
  template: `
    <div class="tx-page">
      <app-tx-top space="learn" back="/toeic" [backLabel]="i18n.t('toeic.nav.home')" [heading]="i18n.t('toeic.nav.course')"
                  [lead]="i18n.t('toeic.learn.lead')" />
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (course(); as c) {
        @if (resume(); as l) {
          <a class="tx-resume" data-mode="learn" [routerLink]="['/toeic/lecon', l.id]">
            <span class="tx-resume-icon" aria-hidden="true"><app-icon name="book" [size]="18" /></span>
            <span class="tx-resume-text">
              <span class="eyebrow">{{ i18n.t('toeic.course.resume') }} · Part {{ l.part }}</span>
              <strong>{{ l.title }}</strong>
            </span>
            <span class="tx-resume-go">{{ i18n.t('toeic.home.continue') }}</span>
          </a>
        }

        @for (g of groups; track g.section) {
          <section class="tx-block" [attr.aria-labelledby]="'tx-sec-' + g.section">
            <h2 class="tx-kicker" [id]="'tx-sec-' + g.section" [attr.data-section]="g.section">{{ i18n.t(g.title) }}</h2>
            <ul class="tx-parts">
              @for (p of g.parts; track p.part) {
                @let s = stateOf(p.part);
                <li>
                  <a class="tx-part-card" [routerLink]="['/toeic/apprendre', p.part]" [attr.data-section]="p.section">
                    <app-tx-part-art [part]="p.part" />
                    <span class="tx-part-num" aria-hidden="true">{{ p.part }}</span>
                    <span class="tx-part-body">
                      <strong><span class="sr-only">Part {{ p.part }} · </span>{{ i18n.t(partName(p.part)) }}</strong>
                      <small>{{ i18n.t(tk('toeic.practice.partHint.' + p.part)) }}</small>
                    </span>
                    <span class="tx-part-foot">
                      <app-tx-bar [value]="s.total ? (100 * s.mastered) / s.total : null" [label]="'Part ' + p.part" />
                      <small>{{ s.mastered === s.total && s.total ? i18n.t('toeic.status.mastered') : i18n.t('toeic.learn.lessons', { done: s.mastered, total: s.total }) }}</small>
                    </span>
                  </a>
                </li>
              }
            </ul>
          </section>
        }

        @if (grammar(); as gr) {
          <section class="tx-block" aria-labelledby="tx-grammar-title" data-section="reading">
            <div class="tx-block-head">
              <h2 class="tx-kicker" id="tx-grammar-title">{{ i18n.t('toeic.grammar.cardTitle') }}</h2>
              <a class="tx-list-go" routerLink="/toeic/grammaire">{{ i18n.t('toeic.grammar.open') }} <span class="tx-flip" aria-hidden="true">→</span></a>
            </div>
            <p class="tx-gr-theme-text">{{ i18n.t('toeic.grammar.cardText', { n: sheetCount() }) }}</p>
            <ul class="tx-gr-themes">
              @for (t of gr; track t.id) {
                <li><a routerLink="/toeic/grammaire" [fragment]="t.id">
                  <strong>{{ t.title }}</strong>
                  <small>{{ i18n.t('toeic.grammar.sheets', { n: t.sheets.length }) }}</small>
                </a></li>
              }
            </ul>
          </section>
        }

        <section class="tx-block" aria-labelledby="tx-method-title">
          <h2 class="tx-kicker" id="tx-method-title">{{ i18n.t('toeic.learn.general') }}</h2>
          <ul class="tx-list">
            <li><a routerLink="/toeic/examen">
              <span class="tx-list-main"><app-icon name="info" [size]="18" /> {{ i18n.t('toeic.hub.guideLink') }}</span>
              <small class="muted">{{ i18n.t('toeic.learn.guideHint') }}</small>
              <span class="tx-flip" aria-hidden="true">→</span>
            </a></li>
            @for (l of strategy(); track l.id) {
              <li><a [routerLink]="['/toeic/lecon', l.id]">
                <span class="tx-list-main"><app-icon name="clock" [size]="18" /> {{ l.title }}</span>
                <small class="muted">{{ i18n.t(tk('toeic.status.' + l.status)) }} · {{ i18n.t('toeic.minutes', { n: l.minutes }) }}</small>
                <span class="tx-flip" aria-hidden="true">→</span>
              </a></li>
            }
          </ul>
        </section>
      } @else if (!error()) {
        <div class="skeleton tx-skel" aria-hidden="true"></div>
      }
    </div>
  `,
})
export class ToeicLearnPage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly partName = partName;
  readonly groups = [
    { section: 'listening', title: tk('toeic.practice.listeningParts'), parts: PARTS.filter(p => p.section === 'listening') },
    { section: 'reading', title: tk('toeic.practice.readingParts'), parts: PARTS.filter(p => p.section === 'reading') },
  ];
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);

  /** La leçon commencée et pas encore maîtrisée : une seule, mise en avant. */
  resume = computed(() => (this.course()?.modules ?? []).flatMap(m => m.chapters.flatMap(c => c.lessons)).find(l => l.status === 'started') ?? null);
  strategy = computed(() => strategyLessons(this.course()));
  grammar = signal<GrammarTheme[] | null>(null);
  sheetCount = computed(() => (this.grammar() ?? []).reduce((n, t) => n + t.sheets.length, 0));

  async ngOnInit() {
    scrollTop();
    this.api.grammar().then(g => this.grammar.set(g), () => null);
    try { this.course.set(await this.api.course()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  stateOf(part: number) {
    const lessons = lessonsOfPart(this.course(), part);
    return { mastered: lessons.filter(l => l.status === 'mastered').length, total: lessons.length };
  }
}

// ---------- Une partie : comprendre, apprendre la méthode, appliquer ----------

/**
 * Le parcours d'une partie, en étapes : comprendre la partie (une description simple), puis ses
 * leçons de méthode (chacune : comprendre, méthode, stratégies, exemple guidé, application), puis la mise en pratique
 * sur toute la partie. L'étape à faire maintenant est la seule mise en avant.
 */
@Component({
  selector: 'app-toeic-part',
  imports: [RouterLink, IconComponent, ToeicTopComponent, ToeicPartArtComponent],
  template: `
    <div class="tx-page">
      @if (part(); as p) {
        <app-tx-top space="learn" back="/toeic/apprendre" [backLabel]="i18n.t('toeic.nav.course')"
                    [eyebrow]="(p.section === 'listening' ? 'Listening' : 'Reading') + ' · Part ' + p.part"
                    [heading]="i18n.t(partName(p.part))" [lead]="g(gk('guide.part.' + p.part + '.do'))">
          <app-tx-part-art art class="tx-top-art" [part]="p.part" />
        </app-tx-top>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

        <ol class="tx-path">
          <!-- 1. Comprendre la partie -->
          <li class="tx-path-step" [class.done]="started()">
            <span class="tx-path-mark" aria-hidden="true">1</span>
            <details class="tx-path-body" [open]="!started()">
              <summary>
                <span class="eyebrow">{{ i18n.t('toeic.lesson.step.understand') }}</span>
                <strong>{{ i18n.t('toeic.learn.understandPart', { n: p.part }) }}</strong>
              </summary>
              <p class="tx-part-about">{{ i18n.t(tk('toeic.learn.about.' + p.part)) }}</p>
            </details>
          </li>

          <!-- 2. Les leçons de méthode -->
          @for (l of lessons(); track l.id; let i = $index) {
            <li class="tx-path-step" [class.done]="l.status === 'mastered'" [class.now]="l.id === current()?.id">
              <span class="tx-path-mark" aria-hidden="true">@if (l.status === 'mastered') { <app-icon name="check" [size]="14" /> } @else { {{ i + 2 }} }</span>
              <div class="tx-path-body">
                <span class="eyebrow">{{ i18n.t('toeic.learn.lessonN', { n: i + 1 }) }} · {{ i18n.t(tk('toeic.status.' + l.status)) }}</span>
                <a class="tx-path-title" [routerLink]="['/toeic/lecon', l.id]">{{ l.title }}</a>
                <p class="muted">{{ l.objective }}</p>
                <p class="tx-path-meta">
                  <span>{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</span>
                  @if (l.bestCheck !== null) { <span>{{ i18n.t('toeic.lesson.best', { n: l.bestCheck }) }}</span> }
                </p>
                @if (l.id === current()?.id) {
                  <a class="primary" [routerLink]="['/toeic/lecon', l.id]">{{ i18n.t(l.status === 'started' ? 'toeic.course.resume' : 'toeic.learn.startLesson') }}</a>
                }
              </div>
            </li>
          }

          <!-- 3. Mettre en pratique -->
          <li class="tx-path-step" [class.now]="!current()">
            <span class="tx-path-mark" aria-hidden="true"><app-icon name="target" [size]="14" /></span>
            <div class="tx-path-body">
              <span class="eyebrow">{{ i18n.t('toeic.lesson.step.apply') }}</span>
              <strong class="tx-path-title">{{ i18n.t('toeic.learn.applyTitle', { n: p.part }) }}</strong>
              <p class="muted">{{ i18n.t('toeic.learn.applyText') }}</p>
              @if (mastery(); as m) { <p class="tx-path-meta"><span>{{ i18n.t('toeic.learn.mastery', { n: m }) }}</span></p> }
              <div class="tx-row-actions">
                <a [class]="current() ? 'secondary' : 'primary'" routerLink="/toeic/pratiquer" [queryParams]="{ ref: 'part:' + p.part }">
                  <app-icon name="target" [size]="16" /> {{ i18n.t('toeic.learn.practice') }}</a>
                <a class="secondary" routerLink="/toeic/se-tester" [queryParams]="{ type: 'targeted', parts: p.part }">
                  <app-icon name="clock" [size]="16" /> {{ i18n.t('toeic.learn.test') }}</a>
              </div>
            </div>
          </li>
        </ol>

        @if (p.part === 5 || p.part === 6) {
          <a class="tx-resume wrap" data-mode="learn" routerLink="/toeic/grammaire">
            <span class="tx-resume-icon" aria-hidden="true"><app-icon name="book" [size]="18" /></span>
            <span class="tx-resume-text">
              <span class="eyebrow">{{ i18n.t('toeic.grammar.title') }}</span>
              <strong>{{ i18n.t('toeic.grammar.relatedText') }}</strong>
            </span>
            <span class="tx-resume-go">{{ i18n.t('toeic.grammar.open') }}</span>
          </a>
        }

        <nav class="tx-pager" [attr.aria-label]="i18n.t('toeic.learn.otherParts')">
          @if (p.part > 1) { <a [routerLink]="['/toeic/apprendre', p.part - 1]"><span class="tx-flip" aria-hidden="true">←</span> Part {{ p.part - 1 }} · {{ i18n.t(partName(p.part - 1)) }}</a> } @else { <span></span> }
          @if (p.part < 7) { <a [routerLink]="['/toeic/apprendre', p.part + 1]">Part {{ p.part + 1 }} · {{ i18n.t(partName(p.part + 1)) }} <span class="tx-flip" aria-hidden="true">→</span></a> }
        </nav>
      } @else {
        <p class="error" role="alert">{{ i18n.t('toeic.learn.unknownPart') }}</p>
        <a routerLink="/toeic/apprendre" class="secondary">{{ i18n.t('toeic.nav.course') }}</a>
      }
    </div>
  `,
})
export class ToeicPartPage implements OnInit {
  private api = inject(ToeicService);
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly partName = partName;
  protected readonly gk = (key: string) => key as GuideKey;

  partNumber = signal(0);
  course = signal<CourseView | null>(null);
  overview = signal<Overview | null>(null);
  error = signal<string | null>(null);

  part = computed(() => PARTS.find(p => p.part === this.partNumber()) ?? null);
  lessons = computed<LessonSummary[]>(() => lessonsOfPart(this.course(), this.partNumber()));
  started = computed(() => this.lessons().some(l => l.status !== 'new'));
  /** L'étape à faire maintenant : la leçon commencée, sinon la première pas encore maîtrisée (null : tout est maîtrisé). */
  current = computed(() => this.lessons().find(l => l.status === 'started') ?? this.lessons().find(l => l.status !== 'mastered') ?? null);
  mastery = computed(() => this.overview()?.parts.find(m => m.key === `part:${this.partNumber()}`)?.percent ?? null);

  ngOnInit() {
    this.route.paramMap.subscribe(async params => {
      scrollTop();
      this.partNumber.set(Number(params.get('part')));
      if (!this.part()) return;
      try {
        const [course, overview] = await Promise.all([this.api.course(), this.api.overview().catch(() => null)]);
        this.course.set(course);
        this.overview.set(overview);
      } catch (e) { this.error.set(apiError(e)); }
    });
  }

  /** Textes du format de l'examen (enregistrés au chargement de ce fichier). */
  g(key: GuideKey, params?: Record<string, string | number>) {
    return this.i18n.t(key as unknown as TextKey, params);
  }
}
