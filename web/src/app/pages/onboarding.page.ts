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
      <span class="eyebrow">Fiche de casting</span>
      <h1 class="casting-title">Qui monte sur scène&nbsp;?</h1>

      <form (ngSubmit)="save()" #f="ngForm">
        <label>Prénom
          <input name="displayName" [(ngModel)]="displayName" required maxlength="50" />
        </label>

        <div class="field-row">
          <label>Je parle
            <select name="native" [(ngModel)]="nativeLanguage" required>
              @for (code of nativeOptions; track code) { <option [value]="code">{{ languages[code] }}</option> }
            </select>
          </label>
          <label>J’apprends
            <select name="target" [(ngModel)]="targetLanguage" required>
              @for (code of targetOptions; track code) { <option [value]="code">{{ languages[code] }}</option> }
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Niveau</legend>
          <div class="chips">
            @for (l of levels; track l.value) {
              <button type="button" class="chip" [class.selected]="level === l.value" (click)="level = l.value">{{ l.label }}</button>
            }
          </div>
        </fieldset>

        <label>Objectif <span class="muted small">(facultatif)</span>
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
      this.router.navigateByUrl('/scenes');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
