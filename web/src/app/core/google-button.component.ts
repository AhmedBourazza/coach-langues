import { Component, ElementRef, NgZone, effect, inject, output, viewChild } from '@angular/core';
import { I18n } from './i18n';
import { LegalService } from './legal';
import { ThemeService } from './theme';

/** Types minimaux de Google Identity Services (bouton « Continuer avec Google »). */
interface GoogleId {
  initialize(options: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string; context?: string }): void;
  renderButton(el: HTMLElement, options: Record<string, unknown>): void;
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

let scriptPromise: Promise<void> | null = null;

/** Charge le script de Google une seule fois, seulement sur la page de connexion. */
function loadGoogleScript(): Promise<void> {
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { scriptPromise = null; reject(new Error('google')); };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Bouton officiel « Continuer avec Google ». Il n'apparaît que si le serveur a un ID client configuré.
 * Renvoie le jeton d'identité, vérifié ensuite par l'API.
 */
@Component({
  selector: 'app-google-button',
  template: `
    @if (legal.info()?.googleClientId) {
      <div class="google-signin">
        <div class="or" aria-hidden="true"><span>{{ i18n.t('login.or') }}</span></div>
        <div #slot class="google-slot"></div>
        <p class="muted small google-note">{{ i18n.t('login.googleNote') }}</p>
      </div>
    }
  `,
})
export class GoogleButtonComponent {
  credential = output<string>();
  legal = inject(LegalService);
  i18n = inject(I18n);
  private theme = inject(ThemeService);
  private zone = inject(NgZone);
  private slot = viewChild<ElementRef<HTMLElement>>('slot');

  constructor() {
    this.legal.load();
    // Rendu (et re-rendu si la langue ou le thème change).
    effect(() => {
      const clientId = this.legal.info()?.googleClientId;
      const el = this.slot()?.nativeElement;
      const locale = this.i18n.lang();
      const dark = this.theme.theme() === 'dark';
      if (!clientId || !el) return;
      loadGoogleScript().then(() => {
        const id = window.google!.accounts.id;
        id.initialize({
          client_id: clientId,
          context: 'signin',
          callback: r => this.zone.run(() => this.credential.emit(r.credential)),
        });
        el.replaceChildren();
        id.renderButton(el, {
          type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
          text: 'continue_with', logo_alignment: 'left', locale, width: Math.min(el.clientWidth || 320, 400),
        });
      }).catch(() => { /* Google injoignable : le formulaire classique reste disponible */ });
    });
  }
}
