import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { LEVELS, Level, Overview, ToeicService, kindName, levelOf, scrollTop, tk } from './toeic';
import { ToeicNavComponent, ToeicScoreComponent } from './toeic-ui';

/**
 * Mon niveau : où l'apprenant en est (niveau déclaré, ancien score, ou « je ne sais pas » → test de positionnement),
 * où il veut aller (score visé, date d'examen, temps par jour) et ce que l'application a mesuré.
 */
@Component({
  selector: 'app-toeic-level',
  imports: [FormsModule, RouterLink, IconComponent, ToeicNavComponent, ToeicScoreComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ i18n.t('toeic.level.title') }}</h1>
      <p class="page-sub">{{ i18n.t('toeic.level.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (loadError()) { <p class="error" role="alert">{{ loadError() }}</p> }

    @if (overview(); as o) {
      <form class="tx-level-form" (ngSubmit)="save()">
        <section class="card tx-section">
          <h2 id="tx-level-now">{{ i18n.t('toeic.level.now') }}</h2>
          <div class="tx-level-grid" role="radiogroup" aria-labelledby="tx-level-now">
            <button type="button" role="radio" class="tx-level-card" [class.selected]="level() === null" [attr.aria-checked]="level() === null" (click)="level.set(null)">
              <span class="tx-level-badge" aria-hidden="true">?</span>
              <strong>{{ i18n.t('toeic.level.unknown') }}</strong>
              <small class="muted">{{ i18n.t('toeic.level.unknownHint') }}</small>
            </button>
            @for (l of levels; track l.level) {
              <button type="button" role="radio" class="tx-level-card" [class.selected]="level() === l.level" [attr.aria-checked]="level() === l.level" (click)="level.set(l.level)">
                <span class="tx-level-badge" [attr.data-level]="l.level" aria-hidden="true">{{ l.level }}</span>
                <strong>{{ l.level }} · {{ i18n.t(tk('toeic.level.name.' + l.level)) }}</strong>
                <small>{{ i18n.t(tk('toeic.level.can.' + l.level)) }}</small>
                <small class="muted">{{ i18n.t('toeic.level.range', { min: l.min, max: l.max }) }}</small>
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
        </section>

        <section class="card tx-section tx-goal">
          <h2>{{ i18n.t('toeic.goal.title') }}</h2>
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
        </section>

        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        @if (saved()) { <p class="tx-note" role="status">{{ i18n.t('toeic.level.saved') }}</p> }
        <div class="tx-row-actions">
          <button type="submit" class="primary" [disabled]="saving()">{{ i18n.t('toeic.goal.save') }}</button>
        </div>
      </form>

      <section class="card tx-section tx-measured">
        <h2>{{ i18n.t('toeic.level.measured') }}</h2>
        @if (o.estimate; as e) {
          <app-tx-score [range]="e" [max]="990" [big]="true" />
          <p>{{ measuredLevel() ? i18n.t('toeic.level.measuredIs', { level: measuredLevel()! }) : i18n.t('toeic.level.measuredBelow') }}</p>
          <p class="muted small">{{ i18n.t('toeic.home.estimateFrom', { kind: i18n.t(kindName(o.estimateKind ?? 'placement')), date: day(o.estimateAt) }) }}</p>
          <p class="tx-disclaimer">{{ i18n.t('toeic.home.estimateNote') }}</p>
        } @else {
          <p class="muted">{{ i18n.t('toeic.level.notMeasured') }}</p>
        }
        <div class="tx-row-actions">
          <a routerLink="/toeic/diagnostic" [class]="o.placementDone ? 'secondary' : 'primary'">
            <app-icon name="question" [size]="18" /> {{ o.placementDone ? i18n.t('toeic.level.redoPlacement') : i18n.t('toeic.level.takePlacement') }}
          </a>
          @if (o.estimate) { <a routerLink="/toeic/statistiques" class="link">{{ i18n.t('toeic.home.details') }}</a> }
        </div>
      </section>
      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    } @else if (!loadError()) {
      <div class="card skeleton tx-skel" aria-hidden="true"></div>
    }
  `,
})
export class ToeicLevelPage implements OnInit {
  private api = inject(ToeicService);
  private router = inject(Router);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly kindName = kindName;
  protected readonly levelOf = levelOf;
  protected readonly Number = Number;
  readonly levels = LEVELS;
  readonly scores = [550, 650, 750, 850, 945];
  readonly minuteChoices = [10, 20, 30, 45, 60];
  readonly today = new Date().toISOString().slice(0, 10);

  overview = signal<Overview | null>(null);
  loadError = signal<string | null>(null);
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

  knownLevel = computed(() => {
    const s = this.knownScore();
    return s && s >= 10 && s <= 990 ? levelOf(s) : null;
  });
  measuredLevel = computed(() => {
    const e = this.overview()?.estimate;
    return e ? levelOf(Math.round((e.low + e.high) / 2)) : null;
  });

  async ngOnInit() {
    scrollTop();
    try {
      const o = await this.api.overview();
      const p = o.profile;
      if (p) {
        this.level.set(p.level);
        this.knownScore.set(p.knownScore);
        this.hadTest.set(p.knownScore !== null);
        this.target.set(p.targetScore);
        if (p.targetScore && !this.scores.includes(p.targetScore)) this.custom.set(p.targetScore);
        this.date.set(p.examDate);
        this.minutes.set(p.minutesPerDay);
      }
      this.overview.set(o);
    } catch (e) {
      this.loadError.set(apiError(e));
    }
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
      // Premier passage sans niveau connu : on le mesure tout de suite. Sinon, retour à l'accueil du TOEIC.
      if (first && profile.level === null && profile.knownScore === null && !this.overview()?.placementDone) this.router.navigate(['/toeic/diagnostic']);
      else if (first) this.router.navigate(['/toeic']);
      else this.saved.set(true);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.saving.set(false);
    }
  }

  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
}
