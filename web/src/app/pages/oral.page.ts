import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { CostComponent } from '../core/credits';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { Scenario, Session, apiError } from '../core/models';
import { sceneImage, sceneText } from '../core/scenes';

interface CallStat {
  date: string; seconds: number; speakingSeconds: number; wordsPerMinute: number | null;
  wordsPerTurn: number | null; fillers: number; talkShare: number | null; mistakes: number;
}
interface Speaking {
  challenge: { scenarioId: number; goalSeconds: number; secondsToday: number; doneToday: boolean; streak: number };
  totalSpeakingSeconds: number;
  calls: number;
  history: CallStat[];
}

/** « Mon oral » : défi du jour (3 minutes d'appel), série de jours, progression mesurée appel après appel. */
@Component({
  selector: 'app-oral',
  imports: [RouterLink, IconComponent, CostComponent],
  template: `
    <header class="page-head">
      <h1>{{ i18n.t('oral.title') }}</h1>
      <p class="page-sub">{{ i18n.t('oral.sub') }}</p>
    </header>
    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (data(); as d) {
      <section class="oral-challenge" [class.done]="d.challenge.doneToday">
        @if (scene(); as sc) { <img [src]="img(sc.slug)" alt="" width="120" height="120" /> }
        <div class="oral-challenge-body">
          <span class="eyebrow">{{ i18n.t('oral.challenge') }}</span>
          @if (scene(); as sc) { <h2>{{ text(sc.slug, 'title') }}</h2> }
          <p class="muted">{{ d.challenge.doneToday ? i18n.t('oral.challengeDone') : i18n.t('oral.challengeText') }}</p>
          <div class="progress"><span [style.width.%]="todayPercent()"></span></div>
          <p class="small muted">{{ i18n.t('oral.progressToday', { done: clock(d.challenge.secondsToday), goal: clock(d.challenge.goalSeconds) }) }}</p>
          @if (!d.challenge.doneToday) {
            <button type="button" class="call-start" [disabled]="starting()" (click)="startChallenge()">
              @if (starting()) { <span class="spinner" aria-hidden="true"></span> } @else { <app-icon name="phone" [size]="18" /> }
              {{ i18n.t('oral.challengeBtn') }} <app-cost action="call_10s" suffix="/10s" />
            </button>
          }
        </div>
      </section>

      @if (current() || due() > 0) {
        <div class="today-next">
          @if (current(); as c) {
            <a class="today-card" [routerLink]="['/scene', c.id]">
              <img [src]="img(c.scenario.slug)" alt="" width="56" height="56" />
              <span><span class="muted small">{{ i18n.t('scenes.inProgress') }}</span><strong>{{ text(c.scenario.slug, 'title') }}</strong></span>
              <span class="go">{{ i18n.t('scenes.resume') }}</span>
            </a>
          }
          @if (due() > 0) {
            <a class="today-card" routerLink="/vocabulaire">
              <span class="today-icon"><app-icon name="cards" [size]="22" /></span>
              <span><span class="muted small">{{ i18n.t('nav.notebook') }}</span><strong>{{ due() }} {{ i18n.t('vocab.due') }}</strong></span>
              <span class="go">→</span>
            </a>
          }
        </div>
      }

      <div class="report-tiles oral-tiles">
        <div><strong>🔥 {{ d.challenge.streak }}</strong><span>{{ i18n.t('oral.streak') }}</span></div>
        <div><strong>{{ clock(d.totalSpeakingSeconds) }}</strong><span>{{ i18n.t('oral.totalSpoke') }}</span></div>
        <div><strong>{{ d.calls }}</strong><span>{{ i18n.t('oral.calls') }}</span></div>
      </div>

      <h2 class="oral-h2">{{ i18n.t('oral.trend') }}</h2>
      @if (d.history.length) {
        <div class="oral-charts">
          @for (c of charts(); track c.label) {
            <figure class="oral-chart">
              <figcaption><span>{{ i18n.t(c.label) }}</span> <strong>{{ c.last ?? '–' }}</strong></figcaption>
              <svg viewBox="0 0 200 60" preserveAspectRatio="none" role="img" [attr.aria-label]="i18n.t(c.label)">
                <polyline [attr.points]="c.points" />
                @for (p of c.dots; track $index) { <circle [attr.cx]="p[0]" [attr.cy]="p[1]" r="2.5" /> }
              </svg>
            </figure>
          }
        </div>
      } @else {
        <p class="muted">{{ i18n.t('oral.trendEmpty') }}</p>
      }

      <a class="oral-shadow" routerLink="/jeux/repete">
        <app-icon name="repeat" [size]="22" /> <span>{{ i18n.t('oral.shadowing') }}</span> <strong>{{ i18n.t('oral.shadowingBtn') }} →</strong>
      </a>
    } @else if (!error()) {
      <div class="un-loading" aria-busy="true"><span class="spinner"></span></div>
    }
  `,
})
export class OralPage implements OnInit {
  private http = inject(HttpClient);
  private api = inject(ApiService);
  private router = inject(Router);
  i18n = inject(I18n);
  img = sceneImage;
  text = (slug: string, field: 'title') => sceneText(this.i18n, slug, field);

  data = signal<Speaking | null>(null);
  scenarios = signal<Scenario[]>([]);
  error = signal<string | null>(null);
  starting = signal(false);
  current = signal<Session | null>(null);
  due = signal(0);

  scene = computed(() => this.scenarios().find(s => s.id === this.data()?.challenge.scenarioId) ?? null);
  todayPercent = computed(() => {
    const c = this.data()?.challenge;
    return c ? Math.min(100, Math.round(100 * c.secondsToday / c.goalSeconds)) : 0;
  });

  /** Petites courbes : une par mesure, sur les 30 derniers appels. */
  charts = computed(() => {
    const h = this.data()?.history ?? [];
    const series: { label: TextKey; values: (number | null)[] }[] = [
      { label: 'oral.wpm', values: h.map(c => c.wordsPerMinute) },
      { label: 'oral.perTurn', values: h.map(c => c.wordsPerTurn) },
      { label: 'oral.fillers', values: h.map(c => c.fillers) },
    ];
    return series.map(s => {
      const pts = s.values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null);
      const max = Math.max(1, ...pts.map(p => p[1]));
      const n = Math.max(1, s.values.length - 1);
      const dots = pts.map(([i, v]) => [Math.round(6 + 188 * i / n), Math.round(54 - 48 * v / max)]);
      return { label: s.label, last: pts.at(-1)?.[1] ?? null, dots, points: dots.map(d => d.join(',')).join(' ') };
    });
  });

  async ngOnInit() {
    try {
      const [d, sc] = await Promise.all([firstValueFrom(this.http.get<Speaking>('/api/speaking')), this.api.scenarios()]);
      this.data.set(d);
      this.scenarios.set(sc);
      // Secondaire : la page s'affiche même si ces deux appels échouent.
      this.api.currentSession().then(s => this.current.set(s && !s.endedAt ? s : null)).catch(() => {});
      this.api.vocabulary().then(v => this.due.set(v.stats.due)).catch(() => {});
    } catch (e) { this.error.set(apiError(e)); }
  }

  async startChallenge() {
    const id = this.data()?.challenge.scenarioId;
    if (!id) return;
    this.starting.set(true);
    try {
      const s = await this.api.startSession(id);
      this.router.navigate(['/scene', s.id], { state: { justStarted: true, autoCall: true } });
    } catch (e) {
      this.error.set(apiError(e));
      this.starting.set(false);
    }
  }

  clock(total: number) {
    const s = Math.max(0, total);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  }
}
