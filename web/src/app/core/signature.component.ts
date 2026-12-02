import { Component, input } from '@angular/core';

/**
 * Signature « made by Ahmed » : un monogramme A dans un cadre arrondi, avec un point d'accent.
 * Le même dessin existe en fichier autonome (public/made-by-ahmed.svg) pour les autres applications.
 */
@Component({
  selector: 'app-signature',
  template: `
    <span class="signature" role="img" [attr.aria-label]="label()" [title]="label()">
      <span class="sig-made" aria-hidden="true">made by</span>
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <rect x="3" y="3" width="42" height="42" rx="12" class="sig-frame" />
        <path d="M14.5 34.5 24 13.5l9.5 21" class="sig-a" />
        <path d="M18.6 26.5h10.8" class="sig-a" />
        <circle cx="35.5" cy="34.5" r="2.6" class="sig-dot" />
      </svg>
    </span>
  `,
})
export class SignatureComponent {
  label = input('Made by Ahmed');
}
