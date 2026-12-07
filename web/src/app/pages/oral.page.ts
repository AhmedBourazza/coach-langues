import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { BusyIconComponent } from '../core/wait-icons.component';
import { Scenario, Session, apiError } from '../core/models';
import { sceneImage, sceneSrcset, sceneText } from '../core/scenes';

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

/**
 * « Mon oral » : défi du jour (une minute de parole, toutes activités orales comprises : appel, scène à l'oral,
 * « Redis-le », jeux), série de jours, progression mesurée appel après appel.
 */
@Component({
  selector: 'app-oral',
  imports: [RouterLink, IconComponent, BusyIconComponent],
  template: `
    <header class="chill-hi">
      <h1>{{ i18n.t('oral.hi', { name: firstName() }) }}</h1>
      @if (data(); as d) { @if (d.challenge.streak > 0) { <span class="today-streak">🔥 {{ d.challenge.streak }}</span> } }
    </header>
    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (data(); as d) {
      <section class="chill-card" [class.done]="d.challenge.doneToday">
        <span class="chill-sticker">{{ i18n.t('oral.challenge') }}</span>
        @if (scene(); as sc) { <img sizes="96px" [srcset]="srcset(sc.slug)" [src]="img(sc.slug)" alt="" width="96" height="96" /> }
        <div class="chill-body">
          @if (scene(); as sc) { <h2>{{ text(sc.slug, 'title') }}</h2> }
          <p>{{ d.challenge.doneToday ? i18n.t('oral.challengeDone') : i18n.t('oral.pitch') }}</p>
          @if (!d.challenge.doneToday) {
            <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="todayPercent()"
                 [attr.aria-label]="i18n.t('oral.challenge')"><span [style.width.%]="todayPercent()"></span></div>
            <p class="chill-count">{{ i18n.t('oral.progressToday', { done: clock(d.challenge.secondsToday), goal: clock(d.challenge.goalSeconds) }) }}</p>
            <div class="chill-actions">
              <button type="button" class="chill-go" [disabled]="starting()" (click)="startChallenge()">
                @if (starting()) { <app-busy-icon kind="phone" /> {{ i18n.t('oral.preparingCall') }} }
                @else { <app-icon name="phone" [size]="18" /> {{ i18n.t('oral.challengeBtn') }} }
              </button>
              <!-- Sans appel : répéter des phrases, gratuit, compte aussi. -->
              <a class="chill-alt" routerLink="/jeux/repete">{{ i18n.t('oral.shadowing') }}</a>
            </div>
          }
        </div>
      </section>

      <!-- Ensuite, au plus une suggestion : reprendre la scène en cours, sinon réviser. -->
      @if (current(); as c) {
        <a class="today-card" [routerLink]="['/scene', c.id]">
          <img sizes="48px" [srcset]="srcset(c.scenario.slug)" [src]="img(c.scenario.slug)" alt="" width="48" height="48" />
          <span><span class="muted small">{{ i18n.t('scenes.inProgress') }}</span><strong>{{ text(c.scenario.slug, 'title') }}</strong></span>
          <span class="go">{{ i18n.t('scenes.resume') }}</span>
        </a>
      } @else if (due() > 0) {
        <a class="today-card" routerLink="/vocabulaire">
          <span class="today-icon"><app-icon name="cards" [size]="20" /></span>
          <span><strong>{{ due() }} {{ i18n.t('vocab.due') }}</strong></span>
          <span class="go">→</span>
        </a>
      }

      @if (d.calls > 0) {
        <details class="chill-trend" open>
          <summary><span aria-hidden="true">📈</span> {{ i18n.t('oral.trend') }} <span class="chev" aria-hidden="true">▾</span></summary>
          <div class="report-tiles oral-tiles">
            <div><strong>{{ clock(d.totalSpeakingSeconds) }}</strong><span>{{ i18n.t('oral.totalSpoke') }}</span></div>
            <div><strong>{{ d.calls }}</strong><span>{{ i18n.t('oral.calls') }}</span></div>
          </div>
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
          }
        </details>
      }

    } @else if (!error()) {
      <!-- Ta journée se prépare : la carte du défi et la suggestion, à leur place. -->
      <div class="today-loading" role="status" [attr.aria-label]="i18n.t('load.today')">
        <div class="chill-card" aria-hidden="true">
          <span class="skeleton today-sk-img"></span>
          <div class="chill-body">
            <div class="skeleton sk-title"></div>
            <div class="skeleton sk-line w-90"></div>
            <div class="skeleton sk-line w-50"></div>
            <div class="skeleton today-sk-btn"></div>
          </div>
        </div>
        <div class="skeleton today-sk-card" aria-hidden="true"></div>
      </div>
    }
  `,
})
export class OralPage implements OnInit {
  private http = inject(HttpClient);
  private api = inject(ApiService);
  private router = inject(Router);
  i18n = inject(I18n);
  private auth = inject(AuthService);
  firstName = computed(() => (this.auth.profile()?.displayName ?? '').split(' ')[0]);
  img = sceneImage;
  srcset = sceneSrcset;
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
