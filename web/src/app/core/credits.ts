import { HttpClient, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Component, HostListener, Injectable, computed, effect, inject, input, signal } from '@angular/core';
import { firstValueFrom, tap } from 'rxjs';
import { AuthService } from './auth.service';
import { I18n } from './i18n';

/** Actions payantes en crédits (mêmes noms que côté serveur). */
export type CreditAction = 'scene_start' | 'scene_message' | 'scene_summary' | 'game_start' | 'game_turn' | 'transcribe' | 'call_10s' | 'call_correction' | 'tts' | 'exam_generate';

export interface Credits {
  daily: number | null;   // null = sans limite
  used: number;
  left: number | null;
  costs: Record<CreditAction, number>;
  resetsAt: string;
}

/** Solde de crédits du jour, partagé par toute l'application et rafraîchi après chaque action. */
@Injectable({ providedIn: 'root' })
export class CreditsService {
  private http = inject(HttpClient);
  readonly state = signal<Credits | null>(null);
  readonly unlimited = computed(() => this.state()?.daily === null);
  private pending: ReturnType<typeof setTimeout> | null = null;

  async refresh() {
    try { this.state.set(await firstValueFrom(this.http.get<Credits>('/api/credits'))); }
    catch { /* le solde se mettra à jour au prochain essai */ }
  }

  /** Rafraîchit peu après une action (regroupe les requêtes rapprochées). */
  refreshSoon() {
    if (this.pending) clearTimeout(this.pending);
    this.pending = setTimeout(() => { this.pending = null; this.refresh(); }, 250);
  }

  cost(action: CreditAction) { return this.state()?.costs[action] ?? null; }

  /** Vrai si le solde permet l'action (ou si le solde n'est pas encore connu). */
  canAfford(action: CreditAction, units = 1) {
    const s = this.state();
    return !s || s.left === null || s.left >= (s.costs[action] ?? 0) * units;
  }

  clear() { this.state.set(null); }
}

/** Après toute action qui peut dépenser des crédits, le solde affiché est mis à jour. */
export const creditsInterceptor: HttpInterceptorFn = (req, next) => {
  const credits = inject(CreditsService);
  const spends = req.method === 'POST' && (/^\/api\/(sessions|games|speech)\b/.test(req.url) || req.url === '/api/exams/toeic/generate');
  if (!spends) return next(req);
  return next(req).pipe(tap({
    next: e => { if (e instanceof HttpResponse) credits.refreshSoon(); },
    error: () => credits.refreshSoon(),
  }));
};

/** Coût d'une action, affiché sur les boutons avant de cliquer : « 2 ⚡ ». */
@Component({
  selector: 'app-cost',
  template: `@if (value() !== null && value()! > 0) {<span class="cost" [class.short]="!affordable()" [title]="i18n.t('credits.costTitle', { n: value()! })">{{ value() }}{{ suffix() }} <span aria-hidden="true">⚡</span></span>}`,
})
export class CostComponent {
  action = input.required<CreditAction>();
  suffix = input('');
  private credits = inject(CreditsService);
  i18n = inject(I18n);
  value = computed(() => this.credits.cost(this.action()));
  affordable = computed(() => this.credits.canAfford(this.action()));
}

/** Jauge de crédits de la barre de navigation, avec le détail des coûts. */
@Component({
  selector: 'app-credits',
  imports: [CostComponent],
  template: `
    @if (credits.state(); as c) {
      <div class="credits">
        <button type="button" class="credits-btn" [class.low]="low()" (click)="toggle($event)" [attr.aria-expanded]="open()"
                [attr.aria-label]="label()" [title]="label()">
          <span aria-hidden="true">⚡</span>
          @if (c.left === null) { <strong>∞</strong> }
          @else {
            <strong>{{ c.left }}</strong><span class="muted">/{{ c.daily }}</span>
            <span class="credits-bar" aria-hidden="true"><i [style.width.%]="percent()"></i></span>
          }
        </button>
        @if (open()) {
          <div class="credits-menu" role="dialog" [attr.aria-label]="i18n.t('credits.title')" (click)="$event.stopPropagation()">
            <strong>{{ i18n.t('credits.title') }}</strong>
            <p class="muted small">
              @if (c.left === null) { {{ i18n.t('credits.unlimited') }} }
              @else { {{ i18n.t('credits.summary', { left: c.left, daily: c.daily!, used: c.used }) }} {{ i18n.t('credits.reset', { time: resetTime() }) }} }
            </p>
            <ul>
              @for (row of rows; track row.action) {
                <li><span>{{ i18n.t(row.label) }}</span><app-cost [action]="row.action" /></li>
              }
              <li><span>{{ i18n.t('credits.free') }}</span><span class="cost">0 ⚡</span></li>
            </ul>
          </div>
        }
      </div>
    }
  `,
})
export class CreditsComponent {
  credits = inject(CreditsService);
  i18n = inject(I18n);
  private auth = inject(AuthService);
  open = signal(false);

  rows = [
    { action: 'scene_start', label: 'credits.sceneStart' },
    { action: 'scene_message', label: 'credits.sceneMessage' },
    { action: 'scene_summary', label: 'credits.sceneSummary' },
    { action: 'call_10s', label: 'credits.call' },
    { action: 'call_correction', label: 'credits.callCorrection' },
    { action: 'transcribe', label: 'credits.transcribe' },
    { action: 'tts', label: 'credits.tts' },
    { action: 'game_start', label: 'credits.gameStart' },
    { action: 'game_turn', label: 'credits.gameTurn' },
    { action: 'exam_generate', label: 'credits.examGenerate' },
  ] as const;

  percent = computed(() => {
    const c = this.credits.state();
    return c?.daily ? Math.round(100 * (c.left ?? 0) / c.daily) : 100;
  });
  low = computed(() => this.credits.state()?.left !== null && this.percent() <= 20);
  label = computed(() => {
    const c = this.credits.state();
    return !c ? '' : c.left === null ? this.i18n.t('credits.unlimited') : this.i18n.t('credits.aria', { left: c.left, daily: c.daily! });
  });
  resetTime = computed(() => {
    const c = this.credits.state();
    return c ? new Date(c.resetsAt).toLocaleTimeString(this.i18n.lang(), { hour: '2-digit', minute: '2-digit' }) : '';
  });

  constructor() {
    // Solde chargé dès la connexion (et à chaque changement de compte), avant toute action.
    effect(() => {
      const id = this.auth.profile()?.id;
      if (id) this.credits.refresh(); else this.credits.clear();
    });
  }

  toggle(e: Event) {
    e.stopPropagation();
    if (!this.open()) this.credits.refresh();
    this.open.set(!this.open());
  }

  @HostListener('document:click') close() { this.open.set(false); }
}
