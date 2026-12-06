import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { apiError } from '../core/models';

/** Lien reçu par email : confirme l'adresse (connecté ou non, sur n'importe quel appareil). */
@Component({
  selector: 'app-verify-email',
  imports: [RouterLink],
  template: `
    <section class="verify-page" aria-live="polite">
      @switch (state()) {
        @case ('pending') {
          <h1>{{ i18n.t('verify.pending') }}</h1>
          <p class="muted" aria-busy="true">…</p>
        }
        @case ('ok') {
          <span class="verify-mark ok" aria-hidden="true">✓</span>
          <h1>{{ i18n.t('verify.okTitle') }}</h1>
          <p>{{ i18n.t('verify.okText') }}</p>
          <a class="primary" [routerLink]="auth.profile() ? '/aujourdhui' : '/login'">
            {{ auth.profile() ? i18n.t('verify.continue') : i18n.t('verify.login') }}
          </a>
        }
        @case ('error') {
          <span class="verify-mark" aria-hidden="true">!</span>
          <h1>{{ i18n.t('verify.errorTitle') }}</h1>
          <p>{{ error() }}</p>
          <a class="secondary" [routerLink]="auth.profile() ? '/profil' : '/login'">
            {{ auth.profile() ? i18n.t('verify.toProfile') : i18n.t('verify.login') }}
          </a>
        }
      }
    </section>
  `,
})
export class VerifyEmailPage implements OnInit {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  auth = inject(AuthService);
  i18n = inject(I18n);

  state = signal<'pending' | 'ok' | 'error'>('pending');
  error = signal('');

  async ngOnInit() {
    const token = this.route.snapshot.queryParamMap.get('token') ?? '';
    try {
      await firstValueFrom(this.http.post('/api/auth/verify-email', { token }));
      await this.auth.ensureProfile(); // connecté sur cet appareil : profil chargé pour afficher « Continuer »
      this.auth.profile.update(p => (p ? { ...p, emailVerified: true } : p));
      this.state.set('ok');
    } catch (e) {
      this.error.set(apiError(e, this.i18n.t('verify.errorText')));
      await this.auth.ensureProfile();
      this.state.set('error');
    }
  }
}
