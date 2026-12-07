import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { apiError } from '../core/models';
import { I18n } from '../core/i18n';
import { GoogleButtonComponent } from '../core/google-button.component';
import { BusyIconComponent } from '../core/wait-icons.component';
import { PasswordToggleComponent } from '../core/password-toggle.component';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, GoogleButtonComponent, BusyIconComponent, PasswordToggleComponent],
  template: `
    <section class="auth-page">
      <div class="poster">
        <div>
          <p class="poster-quote">{{ i18n.t('login.poster1') }}<br /><span>{{ i18n.t('login.poster2') }}</span></p>
          <p>{{ i18n.t('login.posterSub') }}</p>
        </div>
        <div class="poster-scenes" aria-hidden="true">
          @for (s of posterScenes; track s) { <span>{{ i18n.t(s) }}</span> }
        </div>
      </div>

      <div class="auth-form">
      <span class="eyebrow">{{ mode() === 'login' ? i18n.t('login.eyebrowLogin') : i18n.t('login.eyebrowRegister') }}</span>
      <h1>{{ mode() === 'login' ? i18n.t('login.titleLogin') : i18n.t('login.titleRegister') }}</h1>

      <form (ngSubmit)="submit()" #f="ngForm">
        @if (mode() === 'register') {
          <label>{{ i18n.t('login.name') }}
            <input name="displayName" [(ngModel)]="displayName" required maxlength="50" autocomplete="given-name" />
          </label>
        }
        <label>{{ i18n.t('login.email') }}
          <input name="email" type="email" [(ngModel)]="email" required autocomplete="email" />
        </label>
        <div class="password-field">
          <label for="login-password">{{ i18n.t('login.password') }}</label>
          <input id="login-password" name="password" [type]="showPassword() ? 'text' : 'password'" [(ngModel)]="password"
                 required minlength="8" maxlength="128" [attr.aria-describedby]="mode() === 'register' ? 'pw-hint' : null"
                 [autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'" />
          <app-password-toggle for="login-password" [(shown)]="showPassword" />
        </div>
        @if (mode() === 'register') {
          <p id="pw-hint" class="muted small field-hint">{{ i18n.t('login.passwordHint') }}</p>
        } @else {
          <a class="link small forgot-link" routerLink="/mot-de-passe-oublie" [queryParams]="email ? { email } : {}">{{ i18n.t('login.forgot') }}</a>
        }

        @if (mode() === 'register') {
          <label class="check">
            <input type="checkbox" name="acceptTerms" [(ngModel)]="acceptTerms" required />
            <span>{{ i18n.t('login.accept1') }} <a routerLink="/conditions" target="_blank">{{ i18n.t('login.acceptTerms') }}</a>{{ i18n.t('login.accept2') }}
              <a routerLink="/confidentialite" target="_blank">{{ i18n.t('login.acceptPrivacy') }}</a>.</span>
          </label>
          <p class="muted small">{{ i18n.t('login.aiNote') }}</p>
        }

        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

        <button class="primary" type="submit" [disabled]="loading() || f.invalid || (mode() === 'register' && !acceptTerms)">
          @if (loading()) { <app-busy-icon kind="key" /> {{ mode() === 'login' ? i18n.t('login.entering') : i18n.t('login.creating') }} }
          @else { {{ mode() === 'login' ? i18n.t('login.submitLogin') : i18n.t('login.submitRegister') }} }
        </button>
      </form>

      <app-google-button (credential)="withGoogle($event)" />

      <button class="link" type="button" (click)="toggle()">
        {{ mode() === 'login' ? i18n.t('login.toRegister') : i18n.t('login.toLogin') }}
      </button>
      </div>
    </section>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  i18n = inject(I18n);
  posterScenes = ['scene.restaurant.title', 'scene.hotel.title', 'scene.job-interview.title', 'scene.doctor.title', 'scene.complaint.title'] as const;
  private router = inject(Router);

  // /login?mode=register ouvre directement l'inscription (liens « Commencer » de l'accueil).
  mode = signal<'login' | 'register'>(
    inject(ActivatedRoute).snapshot.queryParamMap.get('mode') === 'register' ? 'register' : 'login');
  loading = signal(false);
  error = signal<string | null>(null);
  showPassword = signal(false);
  email = '';
  password = '';
  displayName = '';
  acceptTerms = false;

  toggle() {
    this.mode.update(m => (m === 'login' ? 'register' : 'login'));
    this.error.set(null);
  }

  async withGoogle(credential: string) {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.auth.google(credential);
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/aujourdhui' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }

  async submit() {
    this.loading.set(true);
    this.error.set(null);
    try {
      if (this.mode() === 'login') await this.auth.login(this.email, this.password);
      else await this.auth.register(this.email, this.password, this.displayName, this.acceptTerms);
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/aujourdhui' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
