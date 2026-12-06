import { Component, input } from '@angular/core';

/*
 * Petits indicateurs d'attente à la taille d'une icône, chacun à l'image de ce qui se passe vraiment :
 * - app-voice-prep : la voix se prépare (le haut-parleur est là, ses ondes se forment une à une) ;
 * - app-transcribing : ta voix devient du texte (l'onde se calme, les lignes d'écriture se tracent) ;
 * - app-busy-icon : l'icône d'un bouton fait le geste de ce qu'il attend (la clé tourne, le téléphone sonne,
 *   les cartes se battent).
 * Fichier à part, sans dépendance : le bandeau de dictée (présent sur toutes les pages) l'importe sans alourdir
 * le premier chargement. Tous respectent « réduire les animations ».
 */
/**
 * Attributs communs aux petits indicateurs d'icône : annoncés seulement s'ils portent un libellé
 * (dans un bouton, c'est le bouton qui parle et l'indicateur reste muet).
 */
const quietUnlessLabelled = {
  '[attr.role]': "label() ? 'status' : null",
  '[attr.aria-label]': 'label() || null',
  '[attr.aria-hidden]': "label() ? null : 'true'",
};

/** La voix se prépare : le haut-parleur est là, ses ondes apparaissent l'une après l'autre. */
@Component({
  selector: 'app-voice-prep',
  host: quietUnlessLabelled,
  styles: [`
    :host { display: inline-grid; place-items: center; line-height: 0; vertical-align: middle; }
    .w { opacity: .15; animation: wave 1.3s ease-in-out infinite; }
    .w2 { animation-delay: .22s; }
    @keyframes wave { 0%, 12% { opacity: .15; } 40%, 72% { opacity: 1; } 100% { opacity: .15; } }
    @media (prefers-reduced-motion: reduce) { .w { animation: none; opacity: .45; } }
  `],
  template: `
    <svg viewBox="0 0 24 24" [attr.width]="size()" [attr.height]="size()" fill="none" stroke="currentColor" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" focusable="false">
      <path d="M4 9v6h4l5 4V5L8 9z" />
      <path class="w" d="M16.5 8.5a5 5 0 0 1 0 7" />
      <path class="w w2" d="M19 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  `,
})
export class VoicePrepComponent {
  size = input(20);
  label = input('');
}

/** Ta voix devient du texte : l'onde de la voix s'apaise pendant que les lignes d'écriture se tracent. */
@Component({
  selector: 'app-transcribing',
  host: quietUnlessLabelled,
  styles: [`
    :host { display: inline-grid; place-items: center; line-height: 0; vertical-align: middle; }
    :host-context([dir='rtl']) svg { transform: scaleX(-1); }
    .b { transform-box: fill-box; transform-origin: center; animation: calm 1.6s ease-in-out infinite; }
    .b2 { animation-delay: .12s; } .b3 { animation-delay: .24s; }
    .t { stroke-dasharray: 9; stroke-dashoffset: 9; animation: write 1.6s ease-in-out infinite; }
    .t2 { animation-delay: .2s; } .t3 { animation-delay: .4s; }
    @keyframes calm { 0% { transform: scaleY(1); } 50%, 100% { transform: scaleY(.35); opacity: .45; } }
    @keyframes write { 0%, 20% { stroke-dashoffset: 9; } 60%, 88% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 0; opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .b, .t { animation: none; } .t { stroke-dashoffset: 0; } }
  `],
  template: `
    <svg viewBox="0 0 24 24" [attr.width]="size()" [attr.height]="size()" fill="none" stroke="currentColor" stroke-width="1.9"
         stroke-linecap="round" focusable="false">
      <path class="b" d="M3 9.5v5" /><path class="b b2" d="M6 6.5v11" /><path class="b b3" d="M9 9.5v5" />
      <path class="t" d="M13 8h8" /><path class="t t2" d="M13 12h6" /><path class="t t3" d="M13 16h7" />
    </svg>
  `,
})
export class TranscribingComponent {
  size = input(20);
  label = input('');
}

/** Ce qu'attend un bouton, dit par le geste de son icône. */
export type BusyKind = 'key' | 'phone' | 'cards';

/**
 * L'icône d'un bouton qui attend fait le geste de ce qui se prépare :
 * - key : la clé tourne dans la serrure (connexion, création du compte, démo) ;
 * - phone : le téléphone sonne (l'appel se prépare) ;
 * - cards : les cartes se battent (la révision se prépare).
 */
@Component({
  selector: 'app-busy-icon',
  host: quietUnlessLabelled,
  styles: [`
    :host { display: inline-grid; place-items: center; line-height: 0; vertical-align: middle; }
    svg { overflow: visible; }
    .turn { transform-box: view-box; transform-origin: 8px 15px; animation: turn 1.2s ease-in-out infinite; }
    .ring { transform-box: view-box; transform-origin: 12px 12px; animation: ring 1.1s ease-in-out infinite; }
    .arc { opacity: 0; animation: arc 1.1s ease-out infinite; }
    .arc2 { animation-delay: .15s; }
    .deal { transform-box: view-box; transform-origin: 9px 20px; animation: deal 1.3s ease-in-out infinite; }
    @keyframes turn { 0%, 15% { transform: rotate(0); } 45%, 60% { transform: rotate(-38deg); } 90%, 100% { transform: rotate(0); } }
    @keyframes ring { 0%, 50%, 100% { transform: rotate(0); } 8%, 24%, 40% { transform: rotate(-13deg); } 16%, 32% { transform: rotate(13deg); } }
    @keyframes arc { 0%, 8% { opacity: 0; } 20%, 45% { opacity: 1; } 60%, 100% { opacity: 0; } }
    @keyframes deal { 0%, 10% { transform: none; } 40%, 55% { transform: translate(5px, -3px) rotate(14deg); } 85%, 100% { transform: none; } }
    @media (prefers-reduced-motion: reduce) { .turn, .ring, .arc, .deal { animation: none; } .arc { opacity: .6; } }
  `],
  template: `
    <svg viewBox="0 0 24 24" [attr.width]="size()" [attr.height]="size()" fill="none" stroke="currentColor" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" focusable="false">
      @switch (kind()) {
        @case ('key') {
          <g class="turn"><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l2.5 2.5M15 8l2 2" /></g>
        }
        @case ('phone') {
          <path class="ring" d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
          <path class="arc" d="M15 3.5a6 6 0 0 1 5.5 5.5" /><path class="arc arc2" d="M15 7a2.6 2.6 0 0 1 2 2" />
        }
        @default {
          <path d="M8 3h11a2 2 0 0 1 2 2v12" />
          <rect class="deal" x="3" y="6" width="13" height="15" rx="2" />
        }
      }
    </svg>
  `,
})
export class BusyIconComponent {
  kind = input.required<BusyKind>();
  size = input(18);
  label = input('');
}
