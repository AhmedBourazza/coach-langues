import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { apiError } from '../core/models';
import { BusyIconComponent } from '../core/wait-icons.component';
import { PasswordToggleComponent } from '../core/password-toggle.component';

/** Mot de passe oublié : demande d'un lien par email (même réponse que le compte existe ou non). */
@Component({
  selector: 'app-forgot-password',
  imports: [FormsModule, RouterLink, BusyIconComponent],
  template: `
    <section class="narrow-page">
      <span class="eyebrow">{{ i18n.t('forgot.eyebrow') }}</span>
      @if (!sent()) {
        <h1>{{ i18n.t('forgot.title') }}</h1>
        <p class="muted">{{ i18n.t('forgot.intro') }}</p>
        <form (ngSubmit)="submit()" #f="ngForm">
          <label>{{ i18n.t('login.email') }}
            <input name="email" type="email" [(ngModel)]="email" required email maxlength="254" autocomplete="email" />
          </label>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button class="primary" type="submit" [disabled]="loading() || f.invalid">
            @if (loading()) { <app-busy-icon kind="key" /> {{ i18n.t('forgot.sending') }} } @else { {{ i18n.t('forgot.submit') }} }
          </button>
        </form>
      } @else {
        <h1>{{ i18n.t('forgot.sentTitle') }}</h1>
        <p role="status">{{ message() }}</p>
        <p class="muted small">{{ i18n.t('forgot.sentSpam') }}</p>
        <button type="button" class="secondary" (click)="sent.set(false)">{{ i18n.t('forgot.again') }}</button>
      }
      <p class="narrow-foot"><a routerLink="/login" class="link">{{ i18n.t('forgot.back') }}</a></p>
    </section>
  `,
})
export class ForgotPasswordPage {
  private auth = inject(AuthService);
  i18n = inject(I18n);

  // L'email déjà saisi sur la page de connexion est repris (?email=…).
  email = inject(ActivatedRoute).snapshot.queryParamMap.get('email') ?? '';
  loading = signal(false);
  sent = signal(false);
  error = signal<string | null>(null);
  message = signal('');

  async submit() {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.auth.forgotPassword(this.email.trim());
      this.message.set(this.i18n.t('forgot.sent', { email: this.email.trim() }));
      this.sent.set(true);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}

/** Lien reçu par email (/nouveau-mot-de-passe#token=…) : choix du nouveau mot de passe. */
@Component({
  selector: 'app-reset-password',
  imports: [FormsModule, RouterLink, BusyIconComponent, PasswordToggleComponent],
  template: `
    <section class="narrow-page">
      <span class="eyebrow">{{ i18n.t('forgot.eyebrow') }}</span>
      <h1>{{ i18n.t('reset.title') }}</h1>
      @if (!token) {
        <p class="error" role="alert">{{ i18n.t('reset.noToken') }}</p>
        <a routerLink="/mot-de-passe-oublie" class="primary">{{ i18n.t('reset.newLink') }}</a>
      } @else {
        <p class="muted">{{ i18n.t('reset.intro') }}</p>
        <form (ngSubmit)="submit()" #f="ngForm">
          <div class="password-field">
            <label for="new-password">{{ i18n.t('reset.new') }}</label>
            <input id="new-password" name="password" [type]="show() ? 'text' : 'password'" [(ngModel)]="password"
                   required minlength="8" maxlength="128" autocomplete="new-password" aria-describedby="pw-hint" />
            <app-password-toggle for="new-password" [(shown)]="show" />
          </div>
          <p id="pw-hint" class="muted small field-hint">{{ i18n.t('login.passwordHint') }}</p>
          <label>{{ i18n.t('reset.confirm') }}
            <input name="confirm" [type]="show() ? 'text' : 'password'" [(ngModel)]="confirm" required autocomplete="new-password" />
          </label>
          @if (mismatch()) { <p class="error" role="alert">{{ i18n.t('reset.mismatch') }}</p> }
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
            @if (linkInvalid()) { <a routerLink="/mot-de-passe-oublie" class="link">{{ i18n.t('reset.newLink') }}</a> }
          }
          <button class="primary" type="submit" [disabled]="loading() || f.invalid">
            @if (loading()) { <app-busy-icon kind="key" /> {{ i18n.t('reset.saving') }} } @else { {{ i18n.t('reset.submit') }} }
          </button>
        </form>
      }
    </section>
  `,
})
export class ResetPasswordPage {
  private auth = inject(AuthService);
  private router = inject(Router);
  i18n = inject(I18n);

  token = '';
  password = '';
  confirm = '';
  show = signal(false);
  loading = signal(false);
  mismatch = signal(false);
  error = signal<string | null>(null);
  linkInvalid = signal(false);

  constructor() {
    // Lien ouvert dans un onglet neuf, ou collé dans la barre d'adresse de cette page (seul le fragment change).
    inject(ActivatedRoute).fragment.pipe(takeUntilDestroyed()).subscribe(fragment => {
      const token = readToken(fragment);
      if (!token) return;
      this.token = token;
      this.error.set(null);
      this.linkInvalid.set(false);
      // Le jeton quitte la barre d'adresse (historique, partage d'écran) dès qu'il est lu.
      history.replaceState(history.state, '', location.pathname);
    });
  }

  async submit() {
    this.mismatch.set(this.password !== this.confirm);
    if (this.mismatch()) return;
    this.loading.set(true);
    this.error.set(null);
    this.linkInvalid.set(false);
    try {
      await this.auth.resetPassword(this.token, this.password);
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/aujourdhui' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
      this.linkInvalid.set((e as { error?: { code?: string } })?.error?.code === 'invalid_link');
    } finally {
      this.loading.set(false);
    }
  }
}

/** Jeton du fragment « token=… » (le fragment n'est jamais envoyé au serveur). */
export function readToken(fragment: string | null): string {
  return new URLSearchParams(fragment ?? '').get('token') ?? '';
}

/** Adresse inconnue : page 404 avec des issues claires (au lieu d'un renvoi silencieux vers l'accueil). */
@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `
    <section class="narrow-page not-found">
      <span class="eyebrow">{{ i18n.t('notFound.eyebrow') }}</span>
      <p class="nf-mark" aria-hidden="true">«&nbsp;…&nbsp;»</p>
      <h1>{{ i18n.t('notFound.title') }}</h1>
      <p class="muted">{{ i18n.t('notFound.text') }}</p>
      <div class="row-actions">
        @if (auth.isLoggedIn()) {
          <a routerLink="/aujourdhui" class="primary">{{ i18n.t('nav.oral') }}</a>
          <a routerLink="/scenes" class="secondary">{{ i18n.t('nav.scenes') }}</a>
        } @else {
          <a routerLink="/" class="primary">{{ i18n.t('notFound.home') }}</a>
          <a routerLink="/login" class="secondary">{{ i18n.t('nav.login') }}</a>
        }
      </div>
    </section>
  `,
})
export class NotFoundPage {
  auth = inject(AuthService);
  i18n = inject(I18n);
}
