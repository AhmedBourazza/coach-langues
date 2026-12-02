import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LANGUAGES, LEVELS, Scenario, Session, Usage, apiError } from '../core/models';
import { isAboveLevel, sceneMeta } from '../core/scenes';

/** Grille des scènes : choisir une scène ouvre la page de chat. */
@Component({
  selector: 'app-scenes',
  imports: [FormsModule],
  template: `
    <header class="coach-head">
      <div>
        <h1>Répète en <em>{{ (languages[auth.profile()?.targetLanguage ?? 'en'] || '').toLowerCase() }}</em></h1>
      </div>
      <div class="coach-controls">
        <label class="level-picker"><span class="eyebrow">Niveau</span>
          <select name="level" [ngModel]="auth.profile()?.level" (ngModelChange)="changeLevel($event)" [disabled]="savingLevel()">
            @for (l of levels; track l.value) { <option [value]="l.value">{{ l.label }}</option> }
          </select>
        </label>
        @if (usage(); as u) {
          @if (u.dailyLimit !== null) {
            <span class="ticket-count" title="Scènes gratuites aujourd'hui"><strong>{{ u.sessionsToday }}</strong>/{{ u.dailyLimit }}</span>
          }
        }
      </div>
    </header>

    @if (levelNotice()) { <p class="ok small">{{ levelNotice() }}</p> }
    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (current(); as c) {
      <div class="resume-bar">
        <span><span class="eyebrow">En cours</span> {{ c.scenario.title }}</span>
        <button type="button" class="primary" (click)="resume(c)">Reprendre →</button>
      </div>
    }

    <div class="scene-grid">
      @for (s of scenarios(); track s.id; let i = $index) {
        <button type="button" class="photo-ticket scene-card"
                [class.current]="current()?.scenario?.id === s.id"
                [disabled]="starting() !== null"
                (click)="open(s)">
          <img [src]="meta(s).img" [alt]="meta(s).alt" loading="lazy" width="600" height="450" />
          <span class="card-body">
            <span class="scene-no">
              SC. {{ (i + 1).toString().padStart(2, '0') }}
              <span>
                @if (current()?.scenario?.id === s.id) { <span class="badge live">En cours</span> }
                @if (above(s)) { <span class="badge" title="Plus difficile que ton niveau">{{ s.minLevel }}</span> }
              </span>
            </span>
            <span class="scene-title">{{ s.title }}</span>
            <span class="scene-role">{{ starting() === s.id ? 'Le rideau se lève…' : 'Avec ' + meta(s).role.toLowerCase() }}</span>
          </span>
        </button>
      } @empty {
        @if (!error()) { <p class="muted">Chargement…</p> }
      }
    </div>
  `,
})
export class ScenesPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  auth = inject(AuthService);

  languages = LANGUAGES;
  levels = LEVELS;
  scenarios = signal<Scenario[]>([]);
  current = signal<Session | null>(null);
  usage = signal<Usage | null>(null);
  starting = signal<number | null>(null);
  savingLevel = signal(false);
  levelNotice = signal<string | null>(null);
  error = signal<string | null>(null);

  private hasExchange = computed(() => this.current()?.messages.some(m => m.role === 'User') ?? false);

  meta = (s: Scenario) => sceneMeta(s.slug);
  above = (s: Scenario) => isAboveLevel(s, this.auth.profile()?.level);

  async ngOnInit() {
    try {
      const [scenarios, current, usage] = await Promise.all([
        this.api.scenarios(), this.api.currentSession(), this.api.usage(),
      ]);
      this.scenarios.set(scenarios);
      this.current.set(current);
      this.usage.set(usage);
    } catch (e) {
      this.error.set(apiError(e, 'Impossible de charger les scènes.'));
    }
  }

  resume(s: Session) {
    this.router.navigate(['/scene', s.id]);
  }

  /** Ouvre une scène : reprend celle en cours, sinon en démarre une nouvelle. */
  async open(s: Scenario) {
    const current = this.current();
    if (current?.scenario.id === s.id) return this.resume(current);
    if (current && this.hasExchange() && !confirm(`Terminer « ${current.scenario.title} » et commencer « ${s.title} » ?`)) return;

    this.starting.set(s.id);
    this.error.set(null);
    try {
      const session = await this.api.startSession(s.id);
      this.router.navigate(['/scene', session.id], { state: { justStarted: true } });
    } catch (e) {
      this.error.set(apiError(e));
      this.starting.set(null);
    }
  }

  async changeLevel(level: CefrLevel) {
    const p = this.auth.profile();
    if (!p || !p.nativeLanguage || !p.targetLanguage || p.level === level) return;
    this.savingLevel.set(true);
    this.error.set(null);
    try {
      await this.auth.updateProfile({
        displayName: p.displayName, nativeLanguage: p.nativeLanguage, targetLanguage: p.targetLanguage,
        level, goal: p.goal,
      });
      this.levelNotice.set(`Niveau ${level} appliqué.`);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.savingLevel.set(false);
    }
  }
}
