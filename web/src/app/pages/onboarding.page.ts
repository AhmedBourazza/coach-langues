import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LEVEL_CODES, NATIVE_LANGUAGES, TARGET_LANGUAGES, apiError } from '../core/models';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

@Component({
  selector: 'app-onboarding',
  imports: [FormsModule],
  template: `
    <section class="card casting">
      <span class="eyebrow">{{ i18n.t('onb.eyebrow') }}</span>
      <h1 class="casting-title">{{ i18n.t('onb.title') }}</h1>

      <form (ngSubmit)="save()" #f="ngForm">
        <label>{{ i18n.t('onb.name') }}
          <input name="displayName" [(ngModel)]="displayName" required maxlength="50" />
        </label>

        <div class="field-row">
          <label>{{ i18n.t('onb.speak') }}
            <select name="native" [(ngModel)]="nativeLanguage" required>
              @for (code of nativeOptions; track code) { <option [value]="code">{{ lang(code) }}</option> }
            </select>
          </label>
          <label>{{ i18n.t('onb.learn') }}
            <select name="target" [(ngModel)]="targetLanguage" required>
              @for (code of targetOptions; track code) { <option [value]="code">{{ lang(code) }}</option> }
            </select>
          </label>
        </div>

        <fieldset>
          <legend>{{ i18n.t('onb.level') }}</legend>
          <div class="chips">
            @for (l of levels; track l) {
              <button type="button" class="chip" [class.selected]="level === l" (click)="level = l">{{ levelLabel(l) }}</button>
            }
          </div>
        </fieldset>

        <label><span>{{ i18n.t('onb.goal') }} <span class="muted small">{{ i18n.t('onb.optional') }}</span></span>
          <input name="goal" [(ngModel)]="goal" maxlength="100" [placeholder]="i18n.t('onb.goalPh')" />
        </label>

        @if (error()) { <p class="error">{{ error() }}</p> }

        <button class="primary" type="submit" [disabled]="loading() || f.invalid">{{ loading() ? i18n.t('onb.saving') : i18n.t('onb.submit') }}</button>
      </form>
    </section>
  `,
})
export class OnboardingPage {
  auth = inject(AuthService);
  private router = inject(Router);

  i18n = inject(I18n);
  levels = LEVEL_CODES;
  nativeOptions = NATIVE_LANGUAGES;
  targetOptions = TARGET_LANGUAGES;
  lang = (code: string) => this.i18n.t(`language.${code}` as TextKey);
  levelLabel = (l: CefrLevel) => this.i18n.t(`level.${l}` as TextKey);

  private p = this.auth.profile();
  displayName = this.p?.displayName ?? '';
  nativeLanguage: string = this.p?.nativeLanguage ?? 'fr';
  targetLanguage: string = this.p?.targetLanguage ?? 'en';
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
      this.router.navigateByUrl('/aujourdhui');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
