import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { LANGUAGES, Scenario, apiError } from '../core/models';

@Component({
  selector: 'app-scenarios',
  template: `
    <header class="page-head">
      <h1>Choisis une situation</h1>
      <p class="muted">
        Tu pratiques le <strong>{{ languages[auth.profile()?.targetLanguage ?? 'en'] }}</strong>,
        niveau <strong>{{ auth.profile()?.level }}</strong>.
      </p>
    </header>

    @if (error()) { <p class="error">{{ error() }}</p> }

    <div class="grid">
      @for (s of scenarios(); track s.id) {
        <button class="card scenario" type="button" [disabled]="starting() !== null" (click)="start(s)">
          <span class="badge">{{ s.minLevel }}+</span>
          <h2>{{ s.title }}</h2>
          <p class="muted">{{ s.description }}</p>
          @if (starting() === s.id) { <span class="muted">Le coach se prépare…</span> }
        </button>
      } @empty {
        @if (!error()) { <p class="muted">Chargement…</p> }
      }
    </div>
  `,
})
export class ScenariosPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  auth = inject(AuthService);

  languages = LANGUAGES;
  scenarios = signal<Scenario[]>([]);
  starting = signal<number | null>(null);
  error = signal<string | null>(null);

  async ngOnInit() {
    try {
      this.scenarios.set(await this.api.scenarios());
    } catch (e) {
      this.error.set(apiError(e, 'Impossible de charger les scénarios.'));
    }
  }

  async start(s: Scenario) {
    this.starting.set(s.id);
    this.error.set(null);
    try {
      const session = await this.api.startSession(s.id);
      this.router.navigate(['/sessions', session.id]);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.starting.set(null);
    }
  }
}
