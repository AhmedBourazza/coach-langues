import { Component, inject, input, model } from '@angular/core';
import { I18n } from './i18n';

/**
 * Bouton « afficher / masquer » posé sur un champ mot de passe (hors du libellé, pour ne pas entrer dans le nom
 * accessible du champ). Le champ lui-même reste dans la page, lié par son id.
 */
@Component({
  selector: 'app-password-toggle',
  template: `
    <button type="button" class="pw-toggle" [attr.aria-controls]="for()" [attr.aria-pressed]="shown()"
            [attr.aria-label]="shown() ? i18n.t('login.hidePassword') : i18n.t('login.showPassword')"
            [title]="shown() ? i18n.t('login.hidePassword') : i18n.t('login.showPassword')"
            (click)="shown.set(!shown())">
      @if (shown()) {
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A9.8 9.8 0 0 1 12 5c5 0 8.5 4.2 9.5 7-.4 1.1-1.2 2.5-2.4 3.7M6.6 6.6C4.6 7.9 3.1 9.9 2.5 12c1 2.8 4.5 7 9.5 7 1.7 0 3.2-.5 4.5-1.2" /></svg>
      } @else {
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12C3.5 9.2 7 5 12 5s8.5 4.2 9.5 7c-1 2.8-4.5 7-9.5 7s-8.5-4.2-9.5-7z" /><circle cx="12" cy="12" r="3" /></svg>
      }
    </button>
  `,
})
export class PasswordToggleComponent {
  i18n = inject(I18n);
  /** id du champ mot de passe contrôlé. */
  for = input.required<string>();
  shown = model(false);
}
