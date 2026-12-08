import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CostComponent, CreditsService } from '../core/credits';
import { I18n, registerTexts } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { GUIDE_AR, GUIDE_EN, GUIDE_FR, GuideKey } from '../core/i18n/toeic-guide';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import {
  AttemptSummary, CourseView, GENERATED_PARTS, MockView, ModuleView, Overview, PARTS, SKILLS, StartRequest, ToeicService,
  domainName, kindName, partName, skillName, tk, scrollTop } from './toeic';
import { ToeicAnswerSheetArtComponent, ToeicPartArtComponent } from './toeic-art';
import { ToeicBackComponent, ToeicBarComponent, ToeicModeComponent, ToeicScoreComponent, ToeicTrendComponent } from './toeic-ui';

// Ce que l'on voit, ce que l'on fait et l'astuce de chaque partie : les textes de la page « L'examen », montrés aussi
// à l'endroit où l'on s'entraîne sur cette partie.
registerTexts({ en: GUIDE_EN, fr: GUIDE_FR, ar: GUIDE_AR });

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
const allLessons = (course: CourseView | null) => (course?.modules ?? []).flatMap(m => m.chapters.flatMap(c => c.lessons));

// ---------- Apprendre : la bibliothèque des cours ----------

/**
 * Tous les cours, rangés par compétence (Listening, Reading, stratégie) puis par partie. En tête, un seul cours mis en
 * avant : celui qu'on a commencé, sinon le suivant du parcours. Pas de liste de « cours recommandés » qui répéterait la
 * bibliothèque : l'état de chaque cours (à commencer, commencé, maîtrisé) se lit sur sa ligne.
 */
@Component({
  selector: 'app-toeic-course',
  imports: [RouterLink, IconComponent, ToeicBackComponent, ToeicBarComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="learn">
      <app-tx-back />
      <h1>{{ i18n.t('toeic.nav.course') }}</h1>
    </header>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (course(); as c) {
      @if (highlight(); as l) {
        <a class="tx-continue" data-mode="learn" [routerLink]="['/toeic/lecon', l.id]">
          <span class="eyebrow">{{ i18n.t(l.status === 'started' ? 'toeic.course.resume' : 'toeic.course.upNext') }}</span>
          <strong>{{ l.title }}</strong>
          <span class="muted">@if (l.part) { Part {{ l.part }} · }{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</span>
          <span class="go tx-flip" aria-hidden="true">→</span>
        </a>
      }
      <p class="tx-legend-line muted small" aria-hidden="true">
        <span><i class="tx-lesson-state" data-status="new"></i>{{ i18n.t('toeic.status.new') }}</span>
        <span><i class="tx-lesson-state" data-status="started"></i>{{ i18n.t('toeic.status.started') }}</span>
        <span><i class="tx-lesson-state" data-status="mastered"><app-icon name="check" [size]="12" /></i>{{ i18n.t('toeic.status.mastered') }}</span>
      </p>
      <div class="tx-library">
        @for (col of columns(); track $index) {
          <div class="tx-library-col">
            @for (m of col; track m.id) {
              <section class="tx-shelf" [attr.aria-labelledby]="'tx-shelf-' + m.id">
                <div class="tx-shelf-head">
                  <h2 [id]="'tx-shelf-' + m.id">{{ m.title }}</h2>
                  <p class="tx-shelf-progress">
                    <app-tx-bar [value]="m.total ? (100 * m.mastered) / m.total : null" [label]="m.title" />
                    <span>{{ i18n.t('toeic.course.mastered', { done: m.mastered, total: m.total }) }}</span>
                  </p>
                </div>
                @for (ch of m.chapters; track ch.id) {
                  @if (m.chapters.length > 1 || ch.title !== m.title) { <h3 class="tx-shelf-chapter">{{ ch.title }}</h3> }
                  <ol class="tx-lesson-list">
                    @for (l of ch.lessons; track l.id) {
                      <li>
                        <a [routerLink]="['/toeic/lecon', l.id]" class="tx-lesson-line" [attr.data-status]="l.status">
                          <i class="tx-lesson-state" [attr.data-status]="l.status" aria-hidden="true">@if (l.status === 'mastered') { <app-icon name="check" [size]="12" /> }</i>
                          <span class="tx-lesson-title">{{ l.title }}<span class="sr-only"> · {{ i18n.t(tk('toeic.status.' + l.status)) }}</span></span>
                          <span class="tx-lesson-meta">@if (l.bestCheck !== null) { <b>{{ l.bestCheck }} %</b> }{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</span>
                        </a>
                      </li>
                    }
                  </ol>
                }
              </section>
            }
          </div>
        }
      </div>
    } @else if (!error()) { <p class="muted">{{ i18n.t('toeic.loading') }}</p> }
  `,
})
export class ToeicCoursePage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);

  /** Le cours à reprendre (commencé, pas encore maîtrisé), sinon le suivant du parcours. */
  highlight = computed(() => {
    const lessons = allLessons(this.course());
    return lessons.find(l => l.status === 'started') ?? lessons.find(l => l.id === this.course()?.next) ?? null;
  });

  /** Deux colonnes équilibrées : l'écoute d'un côté, la lecture et la stratégie de l'autre. */
  columns = computed<ModuleView[][]>(() => {
    const modules = this.course()?.modules ?? [];
    return modules.length > 1 ? [modules.slice(0, 1), modules.slice(1)] : [modules];
  });

  async ngOnInit() {
    scrollTop();
    try { this.course.set(await this.api.course()); }
    catch (e) { this.error.set(apiError(e)); }
  }
}

// ---------- Pratiquer : quoi travailler, réglages et lancement sur un seul écran ----------

/**
 * Pratiquer : à gauche, ce qu'on travaille (sa partie la plus faible, ses erreurs à revoir, ou l'une des 7 parties,
 * rangées en Listening et Reading) ; à droite, les réglages de ce choix (notion facultative de cette partie, nombre de
 * questions, chrono pour le Reading), le récapitulatif et le bouton. Sur téléphone, le récapitulatif et le bouton
 * restent en bas de l'écran. La révision des erreurs, autrefois une page à part, est l'un des choix.
 */
@Component({
  selector: 'app-toeic-practice',
  imports: [RouterLink, IconComponent, ToeicBackComponent, ToeicBarComponent, CostComponent, ToeicPartArtComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="practice">
      <app-tx-back />
      <h1>{{ i18n.t('toeic.nav.practice') }}</h1>
    </header>

    <div class="tx-practice">
      <section class="tx-pick" aria-labelledby="tx-pick-title">
        <h2 id="tx-pick-title">{{ i18n.t('toeic.practice.byPart') }}</h2>
        <div role="radiogroup" aria-labelledby="tx-pick-title" class="tx-pick-list">
          <button type="button" role="radio" class="tx-pick-row special" [class.selected]="isMixed()" [attr.aria-checked]="isMixed()" (click)="chooseMixed()">
            <span class="tx-pick-mark" aria-hidden="true"><app-icon name="target" [size]="18" /></span>
            <span class="tx-pick-text"><strong>{{ i18n.t('toeic.practice.mixed') }}</strong><small>{{ i18n.t('toeic.practice.mixedHint') }}</small></span>
            <span class="tx-pick-radio" aria-hidden="true"></span>
          </button>
          @if (due() > 0) {
            <button type="button" role="radio" class="tx-pick-row special" data-mode="review" [class.selected]="review()" [attr.aria-checked]="review()" (click)="chooseReview()">
              <span class="tx-pick-mark" aria-hidden="true"><app-icon name="repeat" [size]="18" /></span>
              <span class="tx-pick-text"><strong>{{ i18n.t('toeic.review.title') }}</strong><small>{{ i18n.plural('toeic.home.reviewsDue', due()) }}</small></span>
              <span class="tx-pick-radio" aria-hidden="true"></span>
            </button>
          }
          @for (g of groups; track g.section) {
            <h3 class="tx-pick-group" [attr.data-section]="g.section">{{ i18n.t(g.title) }}</h3>
            @for (p of g.parts; track p.part) {
              @let m = mastery('part:' + p.part);
              <button type="button" role="radio" class="tx-pick-row" [attr.data-section]="p.section" [class.selected]="part() === p.part && !review()"
                      [attr.aria-checked]="part() === p.part && !review()" (click)="choosePart(p.part)">
                <span class="tx-pick-num" aria-hidden="true">{{ p.part }}</span>
                <span class="tx-pick-text">
                  <strong><span class="sr-only">Part {{ p.part }} · </span>{{ i18n.t(partName(p.part)) }}</strong>
                  <small>{{ i18n.t(tk('toeic.practice.partHint.' + p.part)) }}</small>
                </span>
                @if (m?.percent !== null && m?.percent !== undefined) {
                  <span class="tx-pick-mastery">
                    <app-tx-bar [value]="m!.percent" [weak]="m!.weak" [label]="'Part ' + p.part" />
                    <small aria-hidden="true">{{ m!.percent }} %</small>
                  </span>
                }
                <span class="tx-pick-radio" aria-hidden="true"></span>
              </button>
            }
          }
        </div>
      </section>

      <div class="tx-practice-side">
        <section class="tx-panel" aria-labelledby="tx-settings-title">
          <h2 id="tx-settings-title" class="sr-only">{{ i18n.t('toeic.practice.settings') }}</h2>

          @if (review()) {
            <p class="tx-panel-note">{{ i18n.t('toeic.review.short') }}</p>
            <details class="tx-advanced">
              <summary>{{ i18n.t('toeic.review.howTitle') }}</summary>
              <p>{{ i18n.t('toeic.review.how') }}</p>
              <ol class="tx-boxes" [attr.aria-label]="i18n.t('toeic.review.boxes')">
                @for (d of [1, 3, 7, 14, 30]; track d; let i = $index) { <li><b>{{ i + 1 }}</b><small>{{ i18n.plural('toeic.review.days', d) }}</small></li> }
              </ol>
            </details>
          } @else {
            @if (part() !== null) {
              <fieldset>
                <legend>{{ i18n.t('toeic.practice.notion') }}</legend>
                <div class="tx-chips">
                  <button type="button" class="chip" [class.selected]="skill() === null" [attr.aria-pressed]="skill() === null" (click)="skill.set(null)">{{ i18n.t('toeic.practice.allNotions') }}</button>
                  @for (s of partSkills(); track s.code) {
                    @let sm = mastery('skill:' + s.code);
                    <button type="button" class="chip" [class.selected]="skill() === s.code" [attr.aria-pressed]="skill() === s.code" [class.weak]="sm?.weak" (click)="skill.set(s.code)">
                      {{ i18n.t(skillName(s.code)) }}
                    </button>
                  }
                </div>
              </fieldset>
            }
            <fieldset>
              <legend>{{ i18n.t('toeic.practice.count') }}</legend>
              <div class="tx-chips">
                @for (n of counts; track n) { <button type="button" class="chip" [class.selected]="count() === n" [attr.aria-pressed]="count() === n" (click)="count.set(n)">{{ n }}</button> }
              </div>
            </fieldset>
            @if (canTime()) {
              <label class="tx-check"><input type="checkbox" [checked]="timed()" (change)="timed.set($any($event.target).checked)" /> {{ i18n.t('toeic.practice.timed') }}</label>
              @if (timed()) { <p class="muted small">{{ i18n.t('toeic.practice.timedHint') }}</p> }
            }
            @if (part(); as p) {
              <details class="tx-advanced">
                <summary>{{ i18n.t('toeic.practice.howPart', { n: p }) }}</summary>
                <app-tx-part-art class="tx-panel-art" [part]="p" />
                <dl class="tx-part-facts">
                  <div><dt>{{ g('guide.parts.see') }}</dt><dd>{{ g(gk('guide.part.' + p + '.see')) }}</dd></div>
                  <div><dt>{{ g('guide.parts.do') }}</dt><dd>{{ g(gk('guide.part.' + p + '.do')) }}</dd></div>
                  <div><dt>{{ g('guide.parts.tip') }}</dt><dd>{{ g(gk('guide.part.' + p + '.tip')) }}</dd></div>
                </dl>
                @if (partLessons().length) {
                  <p class="tx-part-lessons"><span>{{ i18n.t('toeic.practice.lessons') }}</span>
                    @for (l of partLessons(); track l.id) { <a [routerLink]="['/toeic/lecon', l.id]" class="link">{{ l.title }}</a> }
                  </p>
                }
              </details>
            }
            @if (generatePart(); as gp) {
              <details class="tx-advanced">
                <summary>{{ i18n.t('toeic.practice.advanced') }}</summary>
                <div class="tx-generate">
                  <p class="small"><strong>{{ i18n.t('toeic.practice.freshTitle') }}</strong> {{ i18n.t('toeic.practice.freshText') }}</p>
                  <button type="button" class="secondary" (click)="generate(gp)" [disabled]="generating()">
                    <app-icon name="sparkles" [size]="16" /> {{ generating() ? i18n.t('toeic.practice.generating') : i18n.t('toeic.practice.generate', { n: gp }) }}
                    <app-cost action="exam_generate" />
                  </button>
                  @if (generated()) { <p class="small" role="status">{{ generated() }}</p> }
                  @if (generateError()) { <p class="error small" role="alert">{{ generateError() }}</p> }
                </div>
              </details>
            }
          }
        </section>

        <!-- Récapitulatif et action principale : toujours visibles, collés au bas de l'écran tant que les réglages le dépassent. -->
        <section class="tx-launch-bar" [attr.aria-label]="i18n.t('toeic.practice.summary')">
          <p class="tx-launch-summary">
            <strong>{{ selectionLabel() }}</strong>
            <span class="muted">{{ detailLine() }}</span>
          </p>
          <button type="button" class="primary" (click)="go()" [disabled]="busy()">
            <app-icon [name]="review() ? 'repeat' : 'target'" [size]="18" /> {{ i18n.t(review() ? 'toeic.review.start' : 'toeic.practice.start') }}
          </button>
          @if (startError()) { <p class="error tx-launch-error" role="alert">{{ startError() }}</p> }
        </section>
      </div>
    </div>
  `,
})
export class ToeicPracticePage extends Starter implements OnInit {
  private route = inject(ActivatedRoute);
  private credits = inject(CreditsService);
  i18n = inject(I18n);
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly tk = tk;
  protected readonly gk = (key: string) => key as GuideKey;
  readonly groups = [
    { section: 'listening', title: tk('toeic.practice.listeningParts'), parts: PARTS.filter(p => p.section === 'listening') },
    { section: 'reading', title: tk('toeic.practice.readingParts'), parts: PARTS.filter(p => p.section === 'reading') },
  ];
  readonly counts = [5, 10, 20];

  overview = signal<Overview | null>(null);
  course = signal<CourseView | null>(null);
  /** Ce qu'on travaille : une partie (null : la plus faible, choisie par le serveur), une notion de cette partie, ou la révision. */
  part = signal<number | null>(null);
  skill = signal<string | null>(null);
  review = signal(false);
  count = signal(10);
  timed = signal(false);
  generating = signal(false);
  generated = signal<string | null>(null);
  generateError = signal<string | null>(null);

  due = computed(() => this.overview()?.reviewsDue ?? 0);
  isMixed = computed(() => this.part() === null && !this.review());
  ref = computed(() => (this.skill() ? `skill:${this.skill()}` : this.part() !== null ? `part:${this.part()}` : null));
  /** Notions travaillées dans la partie choisie. */
  partSkills = computed(() => SKILLS.filter(s => this.part() !== null && s.parts.includes(this.part()!)));
  partLessons = computed(() => allLessons(this.course()).filter(l => l.part === this.part()));
  /** Parties touchées par la sélection (une notion peut couvrir deux parties). */
  selectedParts = computed(() => {
    if (this.review()) return [];
    const s = this.skill();
    if (s) return SKILLS.find(k => k.code === s)?.parts ?? [];
    return this.part() !== null ? [this.part()!] : [];
  });
  canTime = computed(() => this.selectedParts().some(p => p >= 5));
  generatePart = computed(() => {
    const parts = this.selectedParts();
    return !this.skill() && parts.length === 1 && GENERATED_PARTS.includes(parts[0]) ? parts[0] : null;
  });
  selectionLabel = computed(() => {
    if (this.review()) return this.i18n.t('toeic.review.title');
    if (this.skill()) return this.i18n.t(skillName(this.skill()!));
    const p = this.part();
    return p === null ? this.i18n.t('toeic.practice.mixed') : `Part ${p} · ${this.i18n.t(partName(p))}`;
  });
  /** Ce que donnera la séance : parties couvertes par une notion, nombre de questions, type de correction. */
  detailLine = computed(() => {
    if (this.review()) return this.i18n.plural('toeic.home.reviewsDue', this.due());
    const parts = this.selectedParts();
    const where = this.skill() ? (parts.length > 1 ? `Parts ${parts.join('–')} · ` : `Part ${parts[0]} · `) : '';
    const how = this.canTime() && this.timed() ? this.i18n.t('toeic.practice.timedShort') : this.i18n.t('toeic.practice.instant');
    return `${where}${this.i18n.t('toeic.practice.questions', { n: this.count() })} · ${how}`;
  });

  async ngOnInit() {
    const ref = this.route.snapshot.queryParamMap.get('ref');
    if (ref === 'review') this.review.set(true);
    else if (ref && /^part:[1-7]$/.test(ref)) this.part.set(Number(ref.slice(5)));
    else if (ref?.startsWith('skill:')) {
      const s = SKILLS.find(k => `skill:${k.code}` === ref);
      if (s) { this.part.set(s.parts[0]); this.skill.set(s.code); }
    }
    this.credits.refresh();
    const [overview, course] = await Promise.all([this.api.overview().catch(() => null), this.api.course().catch(() => null)]);
    this.overview.set(overview);
    this.course.set(course);
    // Rien à revoir : on revient au choix recommandé.
    if (this.review() && this.due() === 0) this.review.set(false);
  }

  mastery = (key: string) => masteryOf(this.overview(), key);

  /** Textes de la page « L'examen » (enregistrés au chargement de ce fichier). */
  g(key: GuideKey, params?: Record<string, string | number>) {
    return this.i18n.t(key as unknown as TextKey, params);
  }

  chooseMixed() { this.review.set(false); this.part.set(null); this.skill.set(null); }
  chooseReview() { this.review.set(true); }
  choosePart(p: number) {
    if (this.part() !== p) this.skill.set(null);
    this.review.set(false);
    this.part.set(p);
  }

  go() {
    if (this.review()) this.start({ kind: 'review' });
    else this.start({ kind: 'practice', ref: this.ref(), count: this.count(), timed: this.canTime() && this.timed() });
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

// ---------- Se tester : examen blanc complet, mini-examen, résultats ----------

/**
 * Se tester : l'examen blanc complet (une seule expérience, on choisit le sujet), le mini-examen (format court, dit
 * comme tel) et les derniers résultats. Le test de positionnement appartient au parcours de niveau.
 */
@Component({
  selector: 'app-toeic-exams',
  imports: [RouterLink, IconComponent, ToeicBackComponent, ToeicAnswerSheetArtComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="mock">
      <app-tx-back />
      <h1>{{ i18n.t('toeic.nav.exams') }}</h1>
    </header>
    @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }

    <section class="tx-exam-hero" aria-labelledby="tx-mock-title" [class.focus]="focus() === 'mock'">
      <div class="tx-exam-hero-text">
        <p class="eyebrow">{{ i18n.t('toeic.exams.official') }}</p>
        <h2 id="tx-mock-title">{{ i18n.t('toeic.kind.mock') }}</h2>
        <p class="tx-exam-facts">{{ i18n.t('toeic.exams.officialMeta', { n: mocks()[0]?.questions ?? 200 }) }}</p>

        @if (openMock(); as o) {
          <a class="primary" [routerLink]="['/toeic/seance', o.open!.id]">{{ i18n.t('toeic.exams.resume', { done: o.open!.answered, total: o.open!.questions }) }}</a>
        } @else if (mocks().length) {
          @if (mocks().length > 1) {
            <fieldset class="tx-subjects">
              <legend>{{ i18n.t('toeic.exams.subject') }}</legend>
              <div class="tx-chips">
                @for (m of mocks(); track m.id; let i = $index) {
                  <button type="button" class="chip" [class.selected]="selected() === m.id" [attr.aria-pressed]="selected() === m.id" (click)="pick(m.id)">
                    {{ i18n.t('toeic.exams.mock', { n: i + 1 }) }} <small class="muted">· {{ m.last ? i18n.t('toeic.exams.done', { date: day(m.last.submittedAt) }) : i18n.t('toeic.exams.new') }}</small>
                  </button>
                }
              </div>
            </fieldset>
          }
          @if (rules()) {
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
                <button type="button" class="primary" (click)="start({ kind: 'mock', ref: selected() })" [disabled]="busy()">{{ i18n.t('toeic.exams.begin') }}</button>
                <button type="button" class="secondary" (click)="rules.set(false)">{{ i18n.t('toeic.cancel') }}</button>
              </div>
            </div>
          } @else {
            <div class="tx-row-actions">
              <button type="button" class="primary" (click)="rules.set(true)"><app-icon name="trophy" [size]="18" /> {{ i18n.t(selectedMock()?.last ? 'toeic.exams.retake' : 'toeic.exams.take') }}</button>
              @if (selectedMock()?.last; as l) { <a [routerLink]="['/toeic/resultat', l.id]" class="link">{{ i18n.t('toeic.exams.seeResult') }}</a> }
            </div>
          }
        }
      </div>
      <app-tx-answer-sheet-art class="tx-exam-art" />
    </section>

    <section class="tx-exam-alt" aria-labelledby="tx-mini-title" [class.focus]="focus() === 'mini'">
      <div>
        <p class="eyebrow">{{ i18n.t('toeic.exams.short') }}</p>
        <h2 id="tx-mini-title">{{ i18n.t('toeic.kind.mini') }}</h2>
        <p>{{ i18n.t('toeic.exams.miniMeta') }}</p>
        <p class="muted small">{{ i18n.t('toeic.exams.miniText') }}</p>
      </div>
      <button type="button" [class]="focus() === 'mini' ? 'primary' : 'secondary'" (click)="start({ kind: 'mini' })" [disabled]="busy()"><app-icon name="clock" [size]="18" /> {{ i18n.t('toeic.exams.miniGo') }}</button>
    </section>

    <section class="tx-section tx-exam-results" aria-labelledby="tx-results-title">
      <div class="tx-section-head">
        <h2 id="tx-results-title">{{ i18n.t('toeic.exams.results') }}</h2>
        <a routerLink="/toeic/statistiques" class="link small">{{ i18n.t('toeic.home.statsLink') }}</a>
      </div>
      @if (results().length) {
        <ul class="tx-recent">
          @for (h of results(); track h.id) {
            <li><a [routerLink]="['/toeic/resultat', h.id]"><span>{{ i18n.t(kindName(h.kind)) }}@if (subjectOf(h); as n) { · {{ i18n.t('toeic.exams.mock', { n }) }} }</span><small class="muted">{{ day(h.submittedAt) }}</small><b>{{ h.correct }}/{{ h.total }}</b></a></li>
          }
        </ul>
      } @else { <p class="muted">{{ i18n.t('toeic.exams.noResults') }}</p> }
    </section>
    <p class="muted small">{{ i18n.t('toeic.exams.placementHere') }} <a routerLink="/toeic/niveau" class="link">{{ i18n.t('toeic.nav.level') }}</a></p>
    <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
  `,
})
export class ToeicExamsPage extends Starter implements OnInit {
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly kindName = kindName;
  mocks = signal<MockView[]>([]);
  history = signal<AttemptSummary[]>([]);
  selected = signal<string | null>(null);
  rules = signal(false);
  focus = signal<'mock' | 'mini' | null>(null);

  selectedMock = computed(() => this.mocks().find(m => m.id === this.selected()) ?? null);
  /** Un examen blanc commencé se reprend avant d'en commencer un autre. */
  openMock = computed(() => this.mocks().find(m => m.open) ?? null);
  results = computed(() => this.history().filter(h => h.submittedAt && (h.kind === 'mock' || h.kind === 'mini')).slice(0, 5));
  /** Numéro du sujet d'un examen blanc, pour distinguer les lignes de résultats. */
  subjectOf(h: AttemptSummary): number | null { const i = h.kind === 'mock' ? this.mocks().findIndex(m => m.id === h.ref) : -1; return i < 0 ? null : i + 1; }

  async ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    this.focus.set(q.get('mini') ? 'mini' : q.get('mock') ? 'mock' : null);
    try {
      const [mocks, history] = await Promise.all([this.api.mocks(), this.api.history().catch(() => [] as AttemptSummary[])]);
      this.mocks.set(mocks);
      this.history.set(history);
      // Le sujet proposé : celui de l'adresse, sinon le premier jamais passé, sinon le premier.
      const asked = mocks.find(m => m.id === q.get('mock'));
      this.selected.set((asked ?? mocks.find(m => !m.last) ?? mocks[0])?.id ?? null);
      if (asked) this.rules.set(true);
    } catch (e) { this.startError.set(apiError(e)); }
  }

  pick(id: string) {
    this.selected.set(id);
    this.rules.set(false);
  }

  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
}

// ---------- Test de positionnement (parcours de niveau) ----------

@Component({
  selector: 'app-toeic-placement',
  imports: [IconComponent, ToeicBackComponent, ToeicModeComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="assess">
      <app-tx-back to="/toeic/niveau" label="toeic.nav.level" />
      <h1>{{ i18n.t('toeic.kind.placement') }}</h1>
    </header>
    <section class="tx-launch">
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

// ---------- Statistiques (espace de progression, sous « Mon niveau ») ----------

@Component({
  selector: 'app-toeic-stats',
  imports: [RouterLink, IconComponent, ToeicBackComponent, ToeicBarComponent, ToeicScoreComponent, ToeicTrendComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="stats">
      <app-tx-back to="/toeic/niveau" label="toeic.nav.level" />
      <h1>{{ i18n.t('toeic.stats.title') }}</h1>
    </header>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (o(); as d) {
      <dl class="tx-kpis">
        <div><dt>{{ i18n.t('toeic.stats.answers') }}</dt><dd>{{ d.stats.answers }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.success') }}</dt><dd>{{ d.stats.successRate === null ? '—' : d.stats.successRate + ' %' }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.days') }}</dt><dd>{{ d.stats.activeDays }}</dd></div>
        <div><dt>{{ i18n.t('toeic.stats.minutes') }}</dt><dd>{{ d.stats.studyMinutes }}</dd></div>
      </dl>

      <div class="tx-dash">
        <section class="tx-section">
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
        <section class="tx-section">
          <h2>{{ i18n.t('toeic.home.errors') }}</h2>
          @if (d.errors.length) {
            <ul class="tx-errors">
              @for (e of d.errors.slice(0, 6); track e.skill) {
                <li><a routerLink="/toeic/entrainement" [queryParams]="{ ref: 'skill:' + e.skill }">
                  <span>{{ i18n.t(skillName(e.skill)) }}</span><small class="muted">{{ i18n.t('toeic.home.wrongOf', { wrong: e.wrong, total: e.total }) }}</small></a></li>
              }
            </ul>
          } @else { <p class="muted">{{ i18n.t('toeic.home.noErrors') }}</p> }
          <a routerLink="/toeic/entrainement" [queryParams]="d.reviewsDue ? { ref: 'review' } : {}" class="tx-review-cta" [class.due]="d.reviewsDue > 0">
            <app-icon name="repeat" />
            <span>{{ d.reviewsDue ? i18n.plural('toeic.home.reviewsDue', d.reviewsDue) : i18n.t('toeic.home.noReviews') }}</span>
          </a>
        </section>
      </div>

      <div class="tx-dash">
        <section class="tx-section">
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
        <section class="tx-section">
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

      <section class="tx-section">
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

      <section class="tx-section">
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
