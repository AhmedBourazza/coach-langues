import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CostComponent, CreditsService } from '../core/credits';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { GENERATED_PARTS, Overview, PARTS, SKILLS, partName, scrollTop, skillName, tk } from './toeic';
import { ToeicStarter } from './toeic-starter';
import { ToeicBarComponent, ToeicTopComponent } from './toeic-ui';

/** Ce qu'on a choisi de travailler : une partie, une notion (dans sa partie) ou la révision des erreurs. */
type Choice = { kind: 'part'; part: number; skill: string | null } | { kind: 'review' };

/** Lit ?ref= : « part:5 », « skill:verb », « review » ; null pour l'écran de choix. */
export function parsePracticeRef(ref: string | null): Choice | null {
  if (ref === 'review') return { kind: 'review' };
  if (ref && /^part:[1-7]$/.test(ref)) return { kind: 'part', part: Number(ref.slice(5)), skill: null };
  const s = ref?.startsWith('skill:') ? SKILLS.find(k => k.code === ref.slice(6)) : null;
  return s ? { kind: 'part', part: s.parts[0], skill: s.code } : null;
}

/**
 * Pratiquer, en deux écrans. Le choix : la séance recommandée se lance en un clic (la partie la plus faible, choisie
 * par le serveur), la révision des erreurs quand il y en a, les sept parties, puis les erreurs récurrentes. Le réglage
 * (?ref=…) : notion facultative, difficulté, nombre de questions, chrono au Reading, et le bouton. Rien d'autre :
 * le rappel de méthode et les questions neuves (IA, payantes) sont repliés.
 */
@Component({
  selector: 'app-toeic-practice',
  imports: [RouterLink, IconComponent, ToeicTopComponent, ToeicBarComponent, CostComponent],
  template: `
    <div class="tx-page">
      @if (choice(); as c) {
        <!-- ---------- Réglage d'une séance ---------- -->
        <app-tx-top space="practice" back="/toeic/pratiquer" [backLabel]="i18n.t('toeic.nav.practice')" [heading]="setupTitle()"
                    [eyebrow]="c.kind === 'part' ? (c.part >= 5 ? 'Reading' : 'Listening') + ' · Part ' + c.part : null"
                    [lead]="c.kind === 'part' ? i18n.t(tk('toeic.practice.partHint.' + c.part)) : i18n.t('toeic.review.short')" />

        <section class="tx-setup" [attr.aria-label]="i18n.t('toeic.practice.settings')">
          @if (c.kind === 'review') {
            <p>{{ due() ? i18n.plural('toeic.home.reviewsDue', due()) : i18n.t('toeic.home.noReviews') }}</p>
            <details class="tx-more">
              <summary>{{ i18n.t('toeic.review.howTitle') }}</summary>
              <p>{{ i18n.t('toeic.review.how') }}</p>
              <ol class="tx-boxes" [attr.aria-label]="i18n.t('toeic.review.boxes')">
                @for (d of [1, 3, 7, 14, 30]; track d; let i = $index) { <li><b>{{ i + 1 }}</b><small>{{ i18n.plural('toeic.review.days', d) }}</small></li> }
              </ol>
            </details>
          } @else {
            <fieldset>
              <legend>{{ i18n.t('toeic.practice.notion') }}</legend>
              <div class="tx-chips">
                <button type="button" class="chip" [class.selected]="c.skill === null" [attr.aria-pressed]="c.skill === null" (click)="setSkill(null)">{{ i18n.t('toeic.practice.allNotions') }}</button>
                @for (s of partSkills(); track s.code) {
                  <button type="button" class="chip" [class.selected]="c.skill === s.code" [attr.aria-pressed]="c.skill === s.code"
                          [class.weak]="mastery('skill:' + s.code)?.weak" (click)="setSkill(s.code)">{{ i18n.t(skillName(s.code)) }}</button>
                }
              </div>
            </fieldset>
            <fieldset>
              <legend>{{ i18n.t('toeic.prac.level') }}</legend>
              <div class="tx-seg" role="group">
                @for (d of levels; track d.value) {
                  <button type="button" [class.selected]="difficulty() === d.value" [attr.aria-pressed]="difficulty() === d.value" (click)="difficulty.set(d.value)">{{ i18n.t(d.label) }}</button>
                }
              </div>
              <p class="muted small tx-hint">{{ i18n.t(difficulty() === null ? 'toeic.prac.levelAdaptive' : 'toeic.prac.levelFixed') }}</p>
            </fieldset>
            <fieldset>
              <legend>{{ i18n.t('toeic.practice.count') }}</legend>
              <div class="tx-seg" role="group">
                @for (n of counts; track n) { <button type="button" [class.selected]="count() === n" [attr.aria-pressed]="count() === n" (click)="count.set(n)">{{ n }}</button> }
              </div>
            </fieldset>
            @if (canTime()) {
              <label class="tx-switch">
                <input type="checkbox" role="switch" [checked]="timed()" (change)="timed.set($any($event.target).checked)" />
                <span>{{ i18n.t('toeic.practice.timed') }}</span>
              </label>
              @if (timed()) { <p class="muted small">{{ i18n.t('toeic.practice.timedHint') }}</p> }
            }
          }

          <div class="tx-setup-go">
            <p class="tx-setup-summary"><strong>{{ setupTitle() }}</strong><span class="muted">{{ detailLine() }}</span></p>
            <button type="button" class="primary" (click)="go()" [disabled]="busy()">
              <app-icon [name]="c.kind === 'review' ? 'repeat' : 'target'" [size]="18" /> {{ i18n.t(c.kind === 'review' ? 'toeic.review.start' : 'toeic.practice.start') }}
            </button>
          </div>
          @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
        </section>

        @if (c.kind === 'part') {
          <p class="tx-aside-link"><app-icon name="book" [size]="16" /> <a [routerLink]="['/toeic/apprendre', c.part]" class="link">{{ i18n.t('toeic.prac.method', { n: c.part }) }}</a></p>
          @if (generatePart(); as gp) {
            <details class="tx-more">
              <summary>{{ i18n.t('toeic.practice.freshTitle') }}</summary>
              <div class="tx-generate">
                <p class="small">{{ i18n.t('toeic.practice.freshText') }}</p>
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
      } @else {
        <!-- ---------- Choix ---------- -->
        <app-tx-top space="practice" back="/toeic" [backLabel]="i18n.t('toeic.nav.home')" [heading]="i18n.t('toeic.nav.practice')"
                    [lead]="i18n.t('toeic.prac.lead')" />

        <div class="tx-quick">
          <div class="tx-quick-card" data-mode="practice">
            <span class="eyebrow">{{ i18n.t('toeic.prac.recommended') }}</span>
            <strong>{{ recommendedTitle() }}</strong>
            <span class="muted">{{ i18n.t('toeic.prac.recommendedMeta') }}</span>
            <button type="button" class="primary" (click)="quick()" [disabled]="busy()"><app-icon name="target" [size]="18" /> {{ i18n.t('toeic.hub.start') }}</button>
          </div>
          @if (due() > 0) {
            <div class="tx-quick-card" data-mode="review">
              <span class="eyebrow">{{ i18n.t('toeic.review.title') }}</span>
              <strong>{{ i18n.plural('toeic.home.reviewsDue', due()) }}</strong>
              <span class="muted">{{ i18n.t('toeic.review.short') }}</span>
              <button type="button" class="secondary" (click)="start({ kind: 'review' })" [disabled]="busy()"><app-icon name="repeat" [size]="18" /> {{ i18n.t('toeic.review.start') }}</button>
            </div>
          }
        </div>
        @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }

        @for (g of groups; track g.section) {
          <section class="tx-block" [attr.aria-labelledby]="'tx-p-' + g.section">
            <h2 class="tx-kicker" [id]="'tx-p-' + g.section" [attr.data-section]="g.section">{{ i18n.t(g.title) }}</h2>
            <ul class="tx-parts compact">
              @for (p of g.parts; track p.part) {
                @let m = mastery('part:' + p.part);
                <li>
                  <a class="tx-part-card" [routerLink]="[]" [queryParams]="{ ref: 'part:' + p.part }" [attr.data-section]="p.section">
                    <span class="tx-part-num" aria-hidden="true">{{ p.part }}</span>
                    <span class="tx-part-body">
                      <strong><span class="sr-only">Part {{ p.part }} · </span>{{ i18n.t(partName(p.part)) }}</strong>
                      <small>{{ i18n.t(tk('toeic.practice.partHint.' + p.part)) }}</small>
                    </span>
                    <span class="tx-part-foot">
                      <app-tx-bar [value]="m?.percent ?? null" [weak]="m?.weak ?? false" [label]="'Part ' + p.part" />
                      <small>{{ m?.percent == null ? i18n.t('toeic.prac.noData') : m!.percent + ' %' }}</small>
                    </span>
                  </a>
                </li>
              }
            </ul>
          </section>
        }

        @if (errors().length) {
          <section class="tx-block" aria-labelledby="tx-errors-title">
            <h2 class="tx-kicker" id="tx-errors-title">{{ i18n.t('toeic.home.errors') }}</h2>
            <ul class="tx-list">
              @for (e of errors(); track e.skill) {
                <li><a [routerLink]="[]" [queryParams]="{ ref: 'skill:' + e.skill }">
                  <span class="tx-list-main">{{ i18n.t(skillName(e.skill)) }}</span>
                  <small class="muted">{{ i18n.t('toeic.home.wrongOf', { wrong: e.wrong, total: e.total }) }}</small>
                  <span class="tx-list-go">{{ i18n.t('toeic.prac.workOn') }} <span class="tx-flip" aria-hidden="true">→</span></span>
                </a></li>
              }
            </ul>
          </section>
        }
      }
    </div>
  `,
})
export class ToeicPracticePage extends ToeicStarter implements OnInit {
  private route = inject(ActivatedRoute);
  private credits = inject(CreditsService);
  i18n = inject(I18n);
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly tk = tk;
  readonly groups = [
    { section: 'listening', title: tk('toeic.practice.listeningParts'), parts: PARTS.filter(p => p.section === 'listening') },
    { section: 'reading', title: tk('toeic.practice.readingParts'), parts: PARTS.filter(p => p.section === 'reading') },
  ];
  readonly counts = [5, 10, 20];
  readonly levels = [
    { value: null, label: tk('toeic.prac.adaptive') }, { value: 1, label: tk('toeic.prac.easy') },
    { value: 2, label: tk('toeic.prac.medium') }, { value: 3, label: tk('toeic.prac.hard') },
  ];

  overview = signal<Overview | null>(null);
  choice = signal<Choice | null>(null);
  count = signal(10);
  difficulty = signal<number | null>(null);
  timed = signal(false);
  generating = signal(false);
  generated = signal<string | null>(null);
  generateError = signal<string | null>(null);

  due = computed(() => this.overview()?.reviewsDue ?? 0);
  errors = computed(() => (this.overview()?.errors ?? []).slice(0, 4));
  /** La partie que le serveur choisira (la plus faible), si on la connaît déjà. */
  recommendedTitle = computed(() => {
    const w = (this.overview()?.parts ?? []).filter(p => p.percent !== null).sort((a, b) => a.percent! - b.percent!)[0];
    if (!w) return this.i18n.t('toeic.prac.recommendedNew');
    const n = Number(w.key.slice(5));
    return `Part ${n} · ${this.i18n.t(partName(n))}`;
  });
  partSkills = computed(() => {
    const c = this.choice();
    return c?.kind === 'part' ? SKILLS.filter(s => s.parts.includes(c.part)) : [];
  });
  /** Parties couvertes par la sélection (une notion peut couvrir deux parties). */
  selectedParts = computed(() => {
    const c = this.choice();
    if (c?.kind !== 'part') return [];
    return c.skill ? SKILLS.find(k => k.code === c.skill)?.parts ?? [c.part] : [c.part];
  });
  canTime = computed(() => this.selectedParts().some(p => p >= 5));
  generatePart = computed(() => {
    const c = this.choice();
    return c?.kind === 'part' && !c.skill && GENERATED_PARTS.includes(c.part) ? c.part : null;
  });
  setupTitle = computed(() => {
    const c = this.choice();
    if (!c) return '';
    if (c.kind === 'review') return this.i18n.t('toeic.review.title');
    return c.skill ? this.i18n.t(skillName(c.skill)) : `Part ${c.part} · ${this.i18n.t(partName(c.part))}`;
  });
  /** Ce que donnera la séance : parties couvertes par une notion, nombre, difficulté, correction. */
  detailLine = computed(() => {
    const c = this.choice();
    if (c?.kind === 'review') return this.due() ? this.i18n.plural('toeic.home.reviewsDue', this.due()) : this.i18n.t('toeic.home.noReviews');
    const parts = this.selectedParts();
    const where = c?.kind === 'part' && c.skill ? `${parts.length > 1 ? `Parts ${parts.join('–')}` : `Part ${parts[0]}`} · ` : '';
    const level = this.i18n.t(this.levels.find(l => l.value === this.difficulty())!.label);
    const how = this.canTime() && this.timed() ? this.i18n.t('toeic.practice.timedShort') : this.i18n.t('toeic.practice.instant');
    return `${where}${this.i18n.t('toeic.practice.questions', { n: this.count() })} · ${level} · ${how}`;
  });

  ngOnInit() {
    this.route.queryParamMap.subscribe(q => {
      scrollTop();
      this.startError.set(null);
      this.generated.set(null);
      this.generateError.set(null);
      this.choice.set(parsePracticeRef(q.get('ref')));
    });
    this.credits.refresh();
    this.api.overview().then(o => this.overview.set(o), () => null);
  }

  mastery = (key: string) => [...(this.overview()?.parts ?? []), ...(this.overview()?.skills ?? [])].find(m => m.key === key) ?? null;

  setSkill(skill: string | null) {
    const c = this.choice();
    if (c?.kind === 'part') this.choice.set({ ...c, skill });
  }

  /** La séance recommandée : la partie la plus faible, difficulté adaptée, 10 questions. */
  quick() {
    this.start({ kind: 'practice', ref: null, count: 10 });
  }

  go() {
    const c = this.choice();
    if (!c) return;
    if (c.kind === 'review') { this.start({ kind: 'review' }); return; }
    this.start({
      kind: 'practice', ref: c.skill ? `skill:${c.skill}` : `part:${c.part}`, count: this.count(),
      timed: this.canTime() && this.timed(), difficulty: this.difficulty(),
    });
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
