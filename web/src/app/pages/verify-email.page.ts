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
  styles: [`
    .verify-mark.wait { background: var(--paper-3); color: var(--ink); }
    .letter { animation: letter 2s ease-in-out infinite; }
    .tick { stroke-dasharray: 10; stroke-dashoffset: 10; animation: tick 2s ease-in-out infinite; }
    @keyframes letter { 0%, 12% { transform: translateY(6px); } 40%, 82% { transform: none; } 100% { transform: translateY(6px); } }
    @keyframes tick { 0%, 42% { stroke-dashoffset: 10; } 60%, 82% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 0; opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .letter, .tick { animation: none; } .tick { stroke-dashoffset: 0; } }
  `],
  template: `
    <section class="verify-page" aria-live="polite">
      @switch (state()) {
        @case ('pending') {
          <!-- Le lien est vérifié : la lettre sort de l'enveloppe et se fait cocher. -->
          <span class="verify-mark wait" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 10.5 12 4l9 6.5" />
              <g class="letter"><path d="M6.5 14V5.5h11V14" fill="var(--paper-2)" /><path class="tick" d="M9.6 9.4l1.7 1.7 3.2-3.3" /></g>
              <path d="M3 10.5l9 6 9-6V20H3z" fill="var(--paper-3)" />
            </svg>
          </span>
          <h1>{{ i18n.t('verify.pending') }}</h1>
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
