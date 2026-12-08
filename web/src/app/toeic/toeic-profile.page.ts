import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { apiError } from '../core/models';
import {
  AttemptSummary, LEVELS, Level, Overview, PARTS, SKILLS, ToeicService, attemptName, domainName, kindName, levelOf, partName, scrollTop, skillName, tk,
} from './toeic';
import { ToeicBarComponent, ToeicTopComponent, ToeicTrendComponent } from './toeic-ui';

/** Échelle du TOEIC L&R : de 10 à 990. Position en % sur la jauge. */
const onScale = (score: number) => Math.max(0, Math.min(100, ((score - 10) / 980) * 100));
/** Séances qui comptent comme des tests dans l'historique. */
const TEST_KINDS = ['placement', 'mini', 'mock'];

/**
 * Profil : où j'en suis, et rien de plus. En tête, trois repères (niveau, objectif, dernier test) ; puis la
 * progression (jauge estimation / objectif, courbe, maîtrise des 7 parties), l'historique des tests et les réglages
 * (objectif, niveau déclaré). Le détail par notion et le rythme de lecture restent repliés : utiles, pas prioritaires.
 * Au premier passage, le réglage de l'objectif est ouvert et le test de positionnement est proposé.
 */
@Component({
  selector: 'app-toeic-profile',
  imports: [FormsModule, RouterLink, ToeicTopComponent, ToeicBarComponent, ToeicTrendComponent],
  template: `
    <div class="tx-page">
      <app-tx-top space="profile" back="/toeic" [backLabel]="i18n.t('toeic.nav.home')" [heading]="i18n.t('toeic.nav.profile')"
                  [lead]="i18n.t('toeic.profile.lead')" />
      @if (loadError()) { <p class="error" role="alert">{{ loadError() }}</p> }

      @if (overview(); as o) {
        <!-- 1. Trois repères. -->
        <section class="tx-facts" [attr.aria-label]="i18n.t('toeic.hub.standing')">
          <div class="tx-fact">
            <span class="eyebrow">{{ i18n.t('toeic.profile.level') }}</span>
            @if (levelBadge(); as lb) {
              <p class="tx-fact-main"><span class="tx-level-badge" [attr.data-level]="lb">{{ lb }}</span> {{ levelName() }}</p>
              <p class="tx-fact-sub">{{ levelSource() }}</p>
            } @else {
              <p class="tx-fact-main">{{ i18n.t('toeic.home.levelUnknown') }}</p>
              <a routerLink="/toeic/diagnostic" class="link small">{{ i18n.t('toeic.level.takePlacement') }}</a>
            }
          </div>
          <div class="tx-fact">
            <span class="eyebrow">{{ i18n.t('toeic.goal.targetShort') }}</span>
            <p class="tx-fact-main tx-tabular">{{ o.profile?.targetScore ?? '—' }}</p>
            <p class="tx-fact-sub">{{ o.profile?.daysLeft == null ? i18n.t('toeic.hub.noDate') : i18n.plural('toeic.home.daysLeft', o.profile!.daysLeft!) }}</p>
          </div>
          <div class="tx-fact">
            <span class="eyebrow">{{ i18n.t('toeic.profile.lastTest') }}</span>
            @if (lastTest(); as lt) {
              <p class="tx-fact-main tx-tabular">@if (lt.score) { {{ lt.score }} } @else { {{ lt.correct }}/{{ lt.total }} }</p>
              <p class="tx-fact-sub"><a [routerLink]="['/toeic/resultat', lt.id]" class="link">{{ lt.name }}</a> · {{ day(lt.at) }}</p>
            } @else {
              <p class="tx-fact-main">—</p>
              <a routerLink="/toeic/se-tester" class="link small">{{ i18n.t('toeic.profile.firstTest') }}</a>
            }
          </div>
        </section>

        <!-- 2. Progression. -->
        <section class="tx-block" aria-labelledby="tx-progress-title">
          <h2 id="tx-progress-title">{{ i18n.t('toeic.profile.progress') }}</h2>
          <div class="tx-gauge">
            <div class="tx-gauge-figures">
              <p><span class="eyebrow">{{ i18n.t('toeic.home.estimate') }}</span>
                <strong>@if (o.estimate; as e) { {{ e.low }}–{{ e.high }} } @else { — }</strong></p>
              <p class="end"><span class="eyebrow">{{ i18n.t('toeic.home.factTarget') }}</span><strong>{{ o.profile?.targetScore ?? '—' }}</strong></p>
            </div>
            <div class="tx-rail" role="img" [attr.aria-label]="railLabel()">
              @if (o.estimate; as e) { <i class="tx-rail-range" [style.inset-inline-start.%]="pos(e.low)" [style.width.%]="pos(e.high) - pos(e.low)"></i> }
              @if (o.profile?.targetScore; as t) { <i class="tx-rail-target" [style.inset-inline-start.%]="pos(t)"></i> }
            </div>
            <p class="tx-disclaimer">{{ o.estimate ? i18n.t('toeic.home.estimateNote') : i18n.t('toeic.home.noEstimate') }}</p>
          </div>
          @if (series().length > 1) {
            <app-tx-trend [points]="series()" [target]="o.profile?.targetScore ?? null" [label]="i18n.t('toeic.home.trend')" />
          }
          <div class="tx-mastery">
            @for (g of groups; track g.section) {
              <div>
                <h3 class="tx-kicker" [attr.data-section]="g.section">{{ i18n.t(g.title) }}</h3>
                <ul class="tx-rows">
                  @for (p of g.parts; track p.part) {
                    @let m = mastery('part:' + p.part);
                    <li>
                      <span><b>Part {{ p.part }}</b>&ngsp;<small class="muted">{{ i18n.t(partName(p.part)) }}</small></span>
                      <app-tx-bar [value]="m?.percent ?? null" [weak]="m?.weak ?? false" [label]="'Part ' + p.part" />
                      <span class="tx-num-cell">{{ m?.percent == null ? '—' : m!.percent + ' %' }}</span>
                    </li>
                  }
                </ul>
              </div>
            }
          </div>
          <p class="muted small">{{ i18n.t('toeic.home.masteryNote') }}</p>
        </section>

        <!-- 3. Historique des tests. -->
        <section class="tx-block" aria-labelledby="tx-history-title">
          <h2 id="tx-history-title">{{ i18n.t('toeic.profile.history') }}</h2>
          @if (tests().length) {
            <ul class="tx-list">
              @for (h of shownTests(); track h.id) {
                <li>
                  <a [routerLink]="['/toeic/resultat', h.id]">
                    <span class="tx-list-main">{{ name(h) }}</span>
                    <small class="muted">{{ day(h.submittedAt) }}</small>
                    <b class="tx-tabular">@if (h.listening !== null && h.reading !== null) { {{ h.listening + h.reading }} } @else { {{ h.correct }}/{{ h.total }} }</b>
                  </a>
                </li>
              }
            </ul>
            @if (tests().length > 5 && !allTests()) {
              <button type="button" class="link small" (click)="allTests.set(true)">{{ i18n.t('toeic.profile.allTests', { n: tests().length }) }}</button>
            }
          } @else { <p class="muted">{{ i18n.t('toeic.profile.noTests') }}</p> }
        </section>

        <!-- 4. Réglages : objectif et niveau déclaré. -->
        <section class="tx-block" aria-labelledby="tx-goal-title">
          <div class="tx-block-head">
            <h2 id="tx-goal-title">{{ i18n.t('toeic.profile.settings') }}</h2>
            @if (!editing()) { <button type="button" class="secondary small-btn" (click)="editing.set(true)">{{ i18n.t('toeic.hub.edit') }}</button> }
          </div>
          @if (editing()) {
            <form class="tx-goal" (ngSubmit)="save()">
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
              @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
              <div class="tx-row-actions">
                <button type="submit" class="primary" [disabled]="saving()">{{ i18n.t('toeic.goal.save') }}</button>
                @if (o.profile) { <button type="button" class="secondary" (click)="cancel()">{{ i18n.t('toeic.cancel') }}</button> }
              </div>
            </form>
          } @else if (o.profile; as p) {
            <dl class="tx-summary">
              <div><dt>{{ i18n.t('toeic.goal.targetShort') }}</dt><dd>{{ p.targetScore ?? '—' }}@if (p.targetScore && levelOf(p.targetScore)) { <small class="muted"> ≈ {{ levelOf(p.targetScore) }}</small> }</dd></div>
              <div><dt>{{ i18n.t('toeic.goal.dateShort') }}</dt><dd>{{ p.examDate ? longDay(p.examDate) : i18n.t('toeic.hub.noDate') }}</dd></div>
              <div><dt>{{ i18n.t('toeic.goal.minutesShort') }}</dt><dd>{{ i18n.t('toeic.minutes', { n: p.minutesPerDay }) }}</dd></div>
            </dl>
            @if (saved()) { <p class="tx-note" role="status">{{ i18n.t('toeic.level.saved') }}</p> }
          }
          <p class="small tx-redo"><a routerLink="/toeic/diagnostic" class="link">{{ o.placementDone ? i18n.t('toeic.level.redoPlacement') : i18n.t('toeic.level.takePlacement') }}</a></p>
        </section>

        <!-- 5. Le détail, à la demande. -->
        @if (o.stats.answers > 0) {
          <details class="tx-fold">
            <summary><h2>{{ i18n.t('toeic.profile.details') }}</h2></summary>
            <dl class="tx-summary">
              <div><dt>{{ i18n.t('toeic.stats.answers') }}</dt><dd>{{ o.stats.answers }}</dd></div>
              <div><dt>{{ i18n.t('toeic.stats.success') }}</dt><dd>{{ o.stats.successRate === null ? '—' : o.stats.successRate + ' %' }}</dd></div>
              <div><dt>{{ i18n.t('toeic.stats.days') }}</dt><dd>{{ o.stats.activeDays }}</dd></div>
              <div><dt>{{ i18n.t('toeic.stats.minutes') }}</dt><dd>{{ o.stats.studyMinutes }}</dd></div>
            </dl>
            <h3 class="tx-kicker">{{ i18n.t('toeic.stats.pace') }}</h3>
            <ul class="tx-rows">
              @for (p of o.stats.pace; track p.part) {
                <li><span><b>Part {{ p.part }}</b></span>
                  <app-tx-bar [value]="p.averageSeconds === null ? null : paceBar(p.averageSeconds, p.targetSeconds)" [weak]="p.averageSeconds !== null && p.averageSeconds > p.targetSeconds * 1.15" [label]="'Part ' + p.part" />
                  <span class="tx-num-cell">{{ p.averageSeconds === null ? '—' : p.averageSeconds + ' s' }} / {{ p.targetSeconds }} s</span></li>
              }
            </ul>
            <p class="muted small">{{ i18n.t('toeic.stats.paceNote') }}</p>
            <div class="tx-skill-cols">
              @for (dm of domains; track dm) {
                <div>
                  <h3 class="tx-kicker">{{ i18n.t(domainName(dm)) }}</h3>
                  <ul class="tx-rows compact">
                    @for (s of skillsOf(dm); track s.code) {
                      @let m = mastery('skill:' + s.code);
                      <li><a class="tx-row-link" routerLink="/toeic/pratiquer" [queryParams]="{ ref: 'skill:' + s.code }">
                        <span>{{ i18n.t(skillName(s.code)) }}</span>
                        <app-tx-bar [value]="m?.percent ?? null" [weak]="m?.weak ?? false" [label]="i18n.t(skillName(s.code))" />
                        <span class="tx-num-cell">{{ m?.answers ? m!.correct + '/' + m!.answers : '—' }}</span></a></li>
                    }
                  </ul>
                </div>
              }
            </div>
          </details>
        }
        <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
      } @else if (!loadError()) {
        <div class="skeleton tx-skel" aria-hidden="true"></div>
      }
    </div>
  `,
})
export class ToeicProfilePage implements OnInit {
  private api = inject(ToeicService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly levelOf = levelOf;
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly domainName = domainName;
  protected readonly Number = Number;
  readonly levels = LEVELS;
  readonly scores = [550, 650, 750, 850, 945];
  readonly minuteChoices = [10, 20, 30, 45, 60];
  readonly today = new Date().toISOString().slice(0, 10);
  readonly domains = ['listening', 'grammar', 'vocabulary', 'reading'] as const;
  readonly groups = [
    { section: 'listening', title: tk('toeic.practice.listeningParts'), parts: PARTS.filter(p => p.section === 'listening') },
    { section: 'reading', title: tk('toeic.practice.readingParts'), parts: PARTS.filter(p => p.section === 'reading') },
  ];

  overview = signal<Overview | null>(null);
  history = signal<AttemptSummary[]>([]);
  loadError = signal<string | null>(null);
  allTests = signal(false);
  /** Réglages ouverts : toujours sans profil ; sinon à la demande (« Modifier »). */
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
  /** Niveau affiché : mesuré (estimation), sinon déclaré, sinon déduit du dernier score connu. */
  levelBadge = computed(() => {
    const o = this.overview();
    if (o?.estimate) return levelOf(o.estimate.mid) ?? '<A1';
    const p = o?.profile;
    return p?.level ?? (p?.knownScore ? levelOf(p.knownScore) : null);
  });
  levelName = computed(() => {
    const l = this.levelBadge();
    return l && l !== '<A1' ? this.i18n.t(tk('toeic.level.name.' + l)) : '';
  });
  levelSource = computed(() => {
    const o = this.overview();
    if (o?.estimate) return `${o.estimate.low}–${o.estimate.high} · ${this.i18n.t('toeic.profile.measured')}`;
    if (o?.profile?.level) return this.i18n.t('toeic.profile.declared');
    return o?.profile?.knownScore ? this.i18n.t('toeic.home.levelScore', { n: o.profile.knownScore }) : '';
  });
  tests = computed(() => this.history().filter(h => h.submittedAt && TEST_KINDS.includes(h.kind)));
  shownTests = computed(() => (this.allTests() ? this.tests() : this.tests().slice(0, 5)));
  /** Le dernier test remis : son score estimé s'il en a un, sinon ses bonnes réponses. */
  lastTest = computed(() => {
    const h = this.tests()[0];
    if (!h) return null;
    const score = h.listening !== null && h.reading !== null ? h.listening + h.reading : null;
    return { id: h.id, name: this.name(h), at: h.submittedAt!, score, correct: h.correct, total: h.total };
  });
  series = computed(() => (this.overview()?.trend ?? []).map(t => t.total).filter((v): v is number => v !== null));
  railLabel = computed(() => {
    const o = this.overview();
    const target = o?.profile?.targetScore ?? '—';
    return o?.estimate
      ? this.i18n.t('toeic.hub.rail', { low: o.estimate.low, high: o.estimate.high, target })
      : this.i18n.t('toeic.hub.railEmpty', { target });
  });

  async ngOnInit() {
    scrollTop();
    this.declare.set(this.route.snapshot.queryParamMap.has('declarer'));
    try {
      const [o, h] = await Promise.all([this.api.overview(), this.api.history().catch(() => [] as AttemptSummary[])]);
      this.fill(o);
      this.editing.set(!o.profile);
      this.overview.set(o);
      this.history.set(h);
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
      // Premier passage sans niveau connu : on le mesure tout de suite. Sinon, retour à l'accueil du TOEIC.
      if (first && profile.level === null && profile.knownScore === null && !this.overview()?.placementDone) this.router.navigate(['/toeic/diagnostic']);
      else if (first) this.router.navigate(['/toeic']);
      else { this.saved.set(true); this.editing.set(false); }
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.saving.set(false);
    }
  }

  pos = onScale;
  name = (h: AttemptSummary) => attemptName(this.i18n, h.kind, h.ref);
  mastery = (key: string) => [...(this.overview()?.parts ?? []), ...(this.overview()?.skills ?? [])].find(m => m.key === key) ?? null;
  skillsOf = (domain: string) => SKILLS.filter(s => s.domain === domain);
  /** Rythme : 100 % = dans le temps conseillé ; la barre se vide quand on est plus lent. */
  paceBar = (avg: number, target: number) => Math.max(5, Math.min(100, Math.round((100 * target) / Math.max(1, avg))));
  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
  longDay = (iso: string) => new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'long', year: 'numeric' });
  protected readonly kindName = kindName;
}
