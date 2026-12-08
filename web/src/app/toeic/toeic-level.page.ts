import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { apiError } from '../core/models';
import { LEVELS, Level, Overview, ToeicService, kindName, levelOf, scrollTop, tk } from './toeic';
import { ToeicBackComponent, ToeicScoreComponent } from './toeic-ui';

/**
 * Mon niveau : l'espace de progression. Pas encore mesuré : le test de positionnement est l'action principale, et
 * l'on peut aussi dire son niveau (repli). Déjà mesuré : le niveau et le score estimé, puis l'objectif. L'objectif
 * (score visé, date facultative, temps par jour) a des valeurs par défaut et se résume une fois enregistré ; on le
 * modifie à la demande. Les statistiques sont une sous-page.
 */
@Component({
  selector: 'app-toeic-level',
  imports: [FormsModule, RouterLink, ToeicBackComponent, ToeicScoreComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="stats">
      <app-tx-back />
      <h1>{{ i18n.t('toeic.level.title') }}</h1>
    </header>
    @if (loadError()) { <p class="error" role="alert">{{ loadError() }}</p> }

    @if (overview(); as o) {
      @if (o.estimate; as e) {
        <section class="tx-level-now" aria-labelledby="tx-level-now-title">
          <h2 id="tx-level-now-title" class="sr-only">{{ i18n.t('toeic.level.now') }}</h2>
          <span class="tx-level-badge big" [class.below]="!measuredLevel()" [attr.data-level]="measuredLevel()" aria-hidden="true">{{ measuredLevel() ?? belowA1 }}</span>
          <div class="tx-level-now-text">
            <p class="tx-level-name">{{ measuredLevel() ? i18n.t('toeic.level.measuredHead', { level: measuredLevel()! }) : i18n.t('toeic.level.belowHead') }}</p>
            <p class="tx-level-score"><span class="eyebrow">{{ i18n.t('toeic.home.estimate') }}</span> <app-tx-score [range]="e" [max]="990" /></p>
            <p class="muted small">{{ i18n.t('toeic.home.estimateFrom', { kind: i18n.t(kindName(o.estimateKind ?? 'placement')), date: day(o.estimateAt) }) }} · {{ i18n.t('toeic.home.estimateNote') }}</p>
            <p class="tx-row-actions small">
              <a routerLink="/toeic/statistiques" class="link">{{ i18n.t('toeic.home.statsLink') }}</a>
              <a routerLink="/toeic/diagnostic" class="link">{{ i18n.t('toeic.level.redoPlacement') }}</a>
            </p>
          </div>
        </section>
      } @else {
        <section class="tx-focus" data-mode="assess" aria-labelledby="tx-measure-title">
          <h2 id="tx-measure-title">{{ i18n.t('toeic.level.measureTitle') }}</h2>
          <p>{{ i18n.t('toeic.level.measureText') }}</p>
          <a routerLink="/toeic/diagnostic" class="primary">{{ o.placementDone ? i18n.t('toeic.level.redoPlacement') : i18n.t('toeic.level.takePlacement') }}</a>
        </section>
      }

      <form class="tx-level-form" (ngSubmit)="save()">
        @if (editing()) {
          @if (!o.estimate) {
            <details class="tx-know" [open]="openKnown()">
              <summary>{{ i18n.t('toeic.level.know') }}</summary>
              <div class="tx-level-list" role="radiogroup" [attr.aria-label]="i18n.t('toeic.level.now')">
                <button type="button" role="radio" class="tx-level-row" [class.selected]="level() === null" [attr.aria-checked]="level() === null" (click)="level.set(null)">
                  <span class="tx-level-badge" aria-hidden="true">?</span>
                  <strong>{{ i18n.t('toeic.level.unknown') }}</strong>
                </button>
                @for (l of levels; track l.level) {
                  <button type="button" role="radio" class="tx-level-row" [class.selected]="level() === l.level" [attr.aria-checked]="level() === l.level" (click)="level.set(l.level)">
                    <span class="tx-level-badge" [attr.data-level]="l.level">{{ l.level }}</span>
                    <strong>{{ i18n.t(tk('toeic.level.name.' + l.level)) }}</strong>
                    <small class="muted">{{ i18n.t('toeic.level.range', { min: l.min, max: l.max }) }}</small>
                    @if (level() === l.level) { <small class="tx-level-can">{{ i18n.t(tk('toeic.level.can.' + l.level)) }}</small> }
                  </button>
                }
              </div>
              <p class="muted small">{{ i18n.t('toeic.level.rangeNote') }}</p>
              <label class="tx-check">
                <input type="checkbox" [checked]="hadTest()" (change)="setHadTest($any($event.target).checked)" /> {{ i18n.t('toeic.level.hadTest') }}
              </label>
              @if (hadTest()) {
                <label class="tx-known">
                  {{ i18n.t('toeic.level.lastScore') }}
                  <input type="number" name="known" min="10" max="990" step="5" inputmode="numeric" [ngModel]="knownScore()" (ngModelChange)="knownScore.set($event === null || $event === '' ? null : Number($event))" />
                </label>
                @if (knownLevel(); as kl) { <p class="small">{{ i18n.t('toeic.level.scoreIs', { level: kl }) }}</p> }
              }
            </details>
          }

          <section class="tx-goal" aria-labelledby="tx-goal-title">
            <h2 id="tx-goal-title">{{ i18n.t('toeic.goal.title') }}</h2>
            <fieldset>
              <legend>{{ i18n.t('toeic.goal.target') }}</legend>
              <div class="tx-chips">
                @for (s of scores; track s) {
                  <button type="button" class="chip" [class.selected]="target() === s" [attr.aria-pressed]="target() === s" (click)="target.set(s); custom.set(null)">{{ s }} <small class="muted">{{ levelOf(s) }}</small></button>
                }
                <label class="tx-inline">
                  <span class="sr-only">{{ i18n.t('toeic.goal.custom') }}</span>
                  <input type="number" min="10" max="990" step="5" inputmode="numeric" [placeholder]="i18n.t('toeic.goal.custom')"
                         [ngModel]="custom()" (ngModelChange)="setCustom($event)" name="custom" />
                </label>
              </div>
              <p class="muted small tx-hint">{{ i18n.t('toeic.goal.targetHint') }}</p>
            </fieldset>
            <label class="tx-date">
              {{ i18n.t('toeic.goal.date') }}
              <input type="date" name="date" [min]="today" [ngModel]="date()" (ngModelChange)="date.set($event || null)" aria-describedby="tx-date-hint" />
              <span class="muted small tx-hint" id="tx-date-hint">{{ i18n.t('toeic.goal.dateHint') }}</span>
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
              @if (o.profile) { <button type="button" class="secondary" (click)="cancel()">{{ i18n.t('toeic.cancel') }}</button> }
            </div>
          </section>
        } @else if (o.profile; as p) {
          <section class="tx-goal" aria-labelledby="tx-goal-title">
            <div class="tx-section-head">
              <h2 id="tx-goal-title">{{ i18n.t('toeic.goal.title') }}</h2>
              <button type="button" class="link" (click)="editing.set(true)">{{ i18n.t('toeic.hub.edit') }}</button>
            </div>
            <dl class="tx-goal-summary">
              <div><dt>{{ i18n.t('toeic.goal.targetShort') }}</dt><dd>{{ p.targetScore ?? '—' }}@if (p.targetScore && levelOf(p.targetScore)) { <small class="muted"> ≈ {{ levelOf(p.targetScore) }}</small> }</dd></div>
              <div><dt>{{ i18n.t('toeic.goal.dateShort') }}</dt><dd>{{ p.examDate ? longDay(p.examDate) : i18n.t('toeic.hub.noDate') }}</dd></div>
              <div><dt>{{ i18n.t('toeic.goal.minutesShort') }}</dt><dd>{{ i18n.t('toeic.minutes', { n: p.minutesPerDay }) }}</dd></div>
              @if (!o.estimate) {
                <div><dt>{{ i18n.t('toeic.home.factLevel') }}</dt><dd>{{ p.level ? i18n.t('toeic.home.levelDeclared', { level: p.level }) : p.knownScore ? i18n.t('toeic.home.levelScore', { n: p.knownScore }) : i18n.t('toeic.home.levelUnknown') }}</dd></div>
              }
            </dl>
            @if (saved()) { <p class="tx-note" role="status">{{ i18n.t('toeic.level.saved') }}</p> }
          </section>
        }
      </form>

      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    } @else if (!loadError()) {
      <div class="skeleton tx-skel" aria-hidden="true"></div>
    }
  `,
})
export class ToeicLevelPage implements OnInit {
  private api = inject(ToeicService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly kindName = kindName;
  protected readonly levelOf = levelOf;
  protected readonly Number = Number;
  readonly levels = LEVELS;
  readonly belowA1 = '<A1';
  readonly scores = [550, 650, 750, 850, 945];
  readonly minuteChoices = [10, 20, 30, 45, 60];
  readonly today = new Date().toISOString().slice(0, 10);

  overview = signal<Overview | null>(null);
  loadError = signal<string | null>(null);
  /** Formulaire ouvert : toujours sans profil ; sinon à la demande (« Modifier »). */
  editing = signal(true);
  /** On arrive de « Je connais mon niveau » : la liste des niveaux s'ouvre d'emblée. */
  declare = signal(false);
  level = signal<Level | null>(null);
  hadTest = signal(false);
  knownScore = signal<number | null>(null);
  target = signal<number | null>(750);
  custom = signal<number | null>(null);
  date = signal<string | null>(null);
  minutes = signal(20);
  saving = signal(false);
  saved = signal(false);
  error = signal<string | null>(null);

  openKnown = computed(() => this.declare() || this.level() !== null || this.hadTest());
  knownLevel = computed(() => {
    const s = this.knownScore();
    return s && s >= 10 && s <= 990 ? levelOf(s) : null;
  });
  measuredLevel = computed(() => {
    const e = this.overview()?.estimate;
    return e ? levelOf(e.mid) : null;
  });

  async ngOnInit() {
    scrollTop();
    this.declare.set(this.route.snapshot.queryParamMap.has('declarer'));
    try {
      const o = await this.api.overview();
      this.fill(o);
      this.editing.set(!o.profile);
      this.overview.set(o);
    } catch (e) {
      this.loadError.set(apiError(e));
    }
  }

  /** Reprend les valeurs enregistrées (ou garde les valeurs par défaut sans profil). */
  private fill(o: Overview) {
    const p = o.profile;
    if (!p) return;
    this.level.set(p.level);
    this.knownScore.set(p.knownScore);
    this.hadTest.set(p.knownScore !== null);
    this.target.set(p.targetScore);
    this.custom.set(p.targetScore && !this.scores.includes(p.targetScore) ? p.targetScore : null);
    this.date.set(p.examDate);
    this.minutes.set(p.minutesPerDay);
  }

  setHadTest(on: boolean) {
    this.hadTest.set(on);
    if (!on) this.knownScore.set(null);
  }

  setCustom(v: number | string | null) {
    const n = v === null || v === '' ? null : Number(v);
    this.custom.set(n);
    if (n) this.target.set(n);
  }

  cancel() {
    const o = this.overview();
    if (o) this.fill(o);
    this.error.set(null);
    this.editing.set(false);
  }

  async save() {
    const first = !this.overview()?.profile;
    this.saving.set(true);
    this.saved.set(false);
    this.error.set(null);
    try {
      const profile = await this.api.saveProfile({
        targetScore: this.target(), examDate: this.date(), minutesPerDay: this.minutes(), level: this.level(),
        knownScore: this.hadTest() ? this.knownScore() : null,
      });
      this.overview.update(o => (o ? { ...o, profile } : o));
      // Premier passage sans niveau connu : on le mesure tout de suite. Sinon, retour à « Mon parcours ».
      if (first && profile.level === null && profile.knownScore === null && !this.overview()?.placementDone) this.router.navigate(['/toeic/diagnostic']);
      else if (first) this.router.navigate(['/toeic']);
      else { this.saved.set(true); this.editing.set(false); }
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.saving.set(false);
    }
  }

  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
  longDay = (iso: string) => new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'long', year: 'numeric' });
}
