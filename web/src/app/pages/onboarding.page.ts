import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LANGUAGES, LEVELS, apiError } from '../core/models';

@Component({
  selector: 'app-onboarding',
  imports: [FormsModule],
  template: `
    <section class="card casting">
      <div class="card-head">
        <span class="eyebrow">Fiche de casting</span>
        <span class="eyebrow">Nº {{ (auth.profile()?.id ?? '').slice(0, 4).toUpperCase() }}</span>
      </div>
      <h1 class="casting-title">Qui monte sur scène&nbsp;?</h1>
      <p class="muted">Ton partenaire de scène adapte son jeu, son vocabulaire et ses corrections à ton niveau.</p>

      <form (ngSubmit)="save()" #f="ngForm">
        <label>Prénom
          <input name="displayName" [(ngModel)]="displayName" required maxlength="50" />
        </label>

        <label>Ta langue maternelle
          <select name="native" [(ngModel)]="nativeLanguage" required>
            @for (code of nativeOptions; track code) { <option [value]="code">{{ languages[code] }}</option> }
          </select>
        </label>

        <label>La langue que tu veux pratiquer
          <select name="target" [(ngModel)]="targetLanguage" required>
            @for (code of targetOptions; track code) { <option [value]="code">{{ languages[code] }}</option> }
          </select>
        </label>

        <fieldset>
          <legend>Ton niveau</legend>
          <div class="chips">
            @for (l of levels; track l.value) {
              <button type="button" class="chip" [class.selected]="level === l.value" (click)="level = l.value">{{ l.label }}</button>
            }
          </div>
        </fieldset>

        <label>Ton objectif <span class="muted">(facultatif)</span>
          <input name="goal" [(ngModel)]="goal" maxlength="100" placeholder="Voyage, travail, examen…" />
        </label>

        @if (error()) { <p class="error">{{ error() }}</p> }

        <button class="primary" type="submit" [disabled]="loading() || f.invalid">Aller en scène</button>
      </form>
    </section>
  `,
})
export class OnboardingPage {
  auth = inject(AuthService);
  private router = inject(Router);

  languages = LANGUAGES;
  levels = LEVELS;
  nativeOptions = ['fr', 'ar', 'en', 'es', 'de'];
  targetOptions = ['en', 'fr'];

  private p = this.auth.profile();
  displayName = this.p?.displayName ?? '';
  nativeLanguage = this.p?.nativeLanguage ?? 'fr';
  targetLanguage = this.p?.targetLanguage ?? 'en';
  level: CefrLevel = this.p?.level ?? 'A2';
  goal = this.p?.goal ?? '';

  loading = signal(false);
  error = signal<string | null>(null);

  async save() {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.auth.updateProfile({
        displayName: this.displayName,
        nativeLanguage: this.nativeLanguage,
        targetLanguage: this.targetLanguage,
        level: this.level,
        goal: this.goal || null,
      });
      this.router.navigateByUrl('/coach');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
