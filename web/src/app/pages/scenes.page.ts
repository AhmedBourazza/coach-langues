import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LEVEL_CODES, Scenario, Session, Usage, apiError } from '../core/models';
import { isAboveLevel, sceneImage, sceneText } from '../core/scenes';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

/** Grille des scènes : choisir une scène ouvre la page de chat. */
@Component({
  selector: 'app-scenes',
  imports: [FormsModule],
  template: `
    <header class="coach-head">
      <div>
        <h1>{{ i18n.t('scenes.title') }} <em>{{ lang(auth.profile()?.targetLanguage ?? 'en') }}</em></h1>
      </div>
      <div class="coach-controls">
        <label class="level-picker"><span class="eyebrow">{{ i18n.t('scenes.level') }}</span>
          <select name="level" [ngModel]="auth.profile()?.level" (ngModelChange)="changeLevel($event)" [disabled]="savingLevel()">
            @for (l of levels; track l) { <option [value]="l">{{ levelLabel(l) }}</option> }
          </select>
        </label>
        @if (usage(); as u) {
          @if (u.dailyLimit !== null) {
            <span class="ticket-count" [title]="i18n.t('scenes.freeToday')"><strong>{{ u.sessionsToday }}</strong>/{{ u.dailyLimit }}</span>
          }
        }
      </div>
    </header>

    @if (levelNotice()) { <p class="ok small">{{ levelNotice() }}</p> }
    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (current(); as c) {
      <div class="resume-bar">
        <span><span class="eyebrow">{{ i18n.t('scenes.inProgress') }}</span> {{ title(c.scenario) }}</span>
        <button type="button" class="primary" (click)="resume(c)">{{ i18n.t('scenes.resume') }}</button>
      </div>
    }

    <div class="scene-grid">
      @for (s of scenarios(); track s.id; let i = $index) {
        <button type="button" class="photo-ticket scene-card"
                [class.current]="current()?.scenario?.id === s.id"
                [disabled]="starting() !== null"
                (click)="open(s)">
          <img [src]="img(s.slug)" [alt]="text(s, 'alt')" loading="lazy" width="600" height="450" />
          <span class="card-body">
            <span class="scene-no">
              SC. {{ (i + 1).toString().padStart(2, '0') }}
              <span>
                @if (current()?.scenario?.id === s.id) { <span class="badge live">{{ i18n.t('scenes.inProgress') }}</span> }
                @if (above(s)) { <span class="badge" [title]="i18n.t('scenes.harder')">{{ s.minLevel }}</span> }
              </span>
            </span>
            <span class="scene-title">{{ title(s) }}</span>
            <span class="scene-role">{{ starting() === s.id ? i18n.t('scenes.curtain') : i18n.t('scenes.with', { role: lower(text(s, 'role')) }) }}</span>
          </span>
        </button>
      } @empty {
        @if (!error()) {
          @for (i of skeletons; track i) {
            <div class="sk-card" aria-hidden="true"><div class="skeleton sk-img"></div><div class="sk-body"><div class="skeleton sk-line w-30"></div><div class="skeleton sk-line w-90"></div><div class="skeleton sk-line w-50"></div></div></div>
          }
        }
      }
    </div>
  `,
})
export class ScenesPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  auth = inject(AuthService);

  i18n = inject(I18n);
  /** « Avec le serveur » : minuscule au début du rôle (sauf en arabe, sans majuscules). */
  lower = (role: string) => role.charAt(0).toLocaleLowerCase() + role.slice(1);
  levels = LEVEL_CODES;
  skeletons = [1, 2, 3, 4, 5, 6];
  lang = (code: string) => this.i18n.t(`language.${code}` as TextKey);
  levelLabel = (l: CefrLevel) => this.i18n.t(`level.${l}` as TextKey);
  img = sceneImage;
  text = (s: Scenario, field: 'alt' | 'role') => sceneText(this.i18n, s.slug, field);
  title = (s: Scenario) => sceneText(this.i18n, s.slug, 'title', s.title);
  scenarios = signal<Scenario[]>([]);
  current = signal<Session | null>(null);
  usage = signal<Usage | null>(null);
  starting = signal<number | null>(null);
  savingLevel = signal(false);
  levelNotice = signal<string | null>(null);
  error = signal<string | null>(null);

  private hasExchange = computed(() => this.current()?.messages.some(m => m.role === 'User') ?? false);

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
      this.error.set(apiError(e, this.i18n.t('scenes.loadError')));
    }
  }

  resume(s: Session) {
    this.router.navigate(['/scene', s.id]);
  }

  /** Ouvre une scène : reprend celle en cours, sinon en démarre une nouvelle. */
  async open(s: Scenario) {
    const current = this.current();
    if (current?.scenario.id === s.id) return this.resume(current);
    if (current && this.hasExchange() && !confirm(this.i18n.t('scenes.confirmSwitch', { current: this.title(current.scenario), next: this.title(s) }))) return;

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
      this.levelNotice.set(this.i18n.t('scenes.levelApplied', { level }));
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.savingLevel.set(false);
    }
  }
}
