import { Component, input } from '@angular/core';

/**
 * Logo de Réplique : un guillemet français « — le signe du dialogue —
 * suivi du nom en Fraunces. Le guillemet seul sert d'icône (favicon, petits formats).
 */
@Component({
  selector: 'app-logo',
  template: `
    <span class="logo" [class.large]="size() === 'large'">
      <svg class="logo-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="M22 13 11 24l11 11M37 13 26 24l11 11" />
      </svg>
      @if (wordmark()) { <span class="logo-word">Réplique</span> }
    </span>
  `,
})
export class LogoComponent {
  size = input<'normal' | 'large'>('normal');
  wordmark = input(true);
}
