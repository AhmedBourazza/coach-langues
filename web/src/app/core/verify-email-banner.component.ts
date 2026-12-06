import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { I18n } from './i18n';
import { apiError } from './models';

/**
 * Bandeau sur toutes les pages tant que l'adresse email n'est pas confirmée : dit où est le lien et permet de le
 * renvoyer. Masquable jusqu'à la fin de la visite (il revient à la prochaine), sauf sur le profil où il reste visible.
 */
@Component({
  selector: 'app-verify-email-banner',
  template: `
    @if (auth.profile(); as p) {
      @if (p.emailVerified === false && (!hidden() || onProfile())) {
        <div class="demo-banner verify-banner" role="status">
          <span>{{ i18n.t('verify.bannerText', { email: p.email }) }}</span>
          @if (resent()) {
            <strong>{{ i18n.t('verify.resent') }}</strong>
          } @else {
            <button type="button" class="link" (click)="resend()" [disabled]="resending()">{{ resending() ? i18n.t('verify.sending') : i18n.t('verify.resend') }}</button>
          }
          @if (error()) { <span class="verify-banner-error">{{ error() }}</span> }
          <button type="button" class="link verify-banner-close" (click)="hide()" [attr.aria-label]="i18n.t('verify.later')">
            {{ i18n.t('verify.later') }}
          </button>
        </div>
      }
    }
  `,
})
export class VerifyEmailBannerComponent {
  private http = inject(HttpClient);
  private router = inject(Router);
  auth = inject(AuthService);
  i18n = inject(I18n);

  private static readonly HiddenKey = 'coach.verifyBannerHidden';
  hidden = signal(readHidden());
  resending = signal(false);
  resent = signal(false);
  error = signal<string | null>(null);

  onProfile = () => this.router.url.startsWith('/profil');

  async resend() {
    this.resending.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.http.post('/api/profile/resend-verification', {}));
      this.resent.set(true);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.resending.set(false);
    }
  }

  hide() {
    this.hidden.set(true);
    try { sessionStorage.setItem(VerifyEmailBannerComponent.HiddenKey, '1'); } catch { /* stockage indisponible */ }
  }
}

function readHidden(): boolean {
  try { return sessionStorage.getItem('coach.verifyBannerHidden') === '1'; } catch { return false; }
}
