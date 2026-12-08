import { Component, input } from '@angular/core';

/**
 * Illustrations dessinées pour l'application (aucune image officielle : les documents d'ETS sont protégés et les photos
 * sont interdites en salle d'examen). Couleurs du thème, lisibles en clair comme en sombre.
 */
const ART_STYLES = `
  :host { display: block; color: var(--ink); }
  svg { display: block; width: 100%; height: auto; overflow: visible; }
  .tx-stroke { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .thin { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; opacity: .55; }
  .paper { fill: var(--paper-2); stroke: currentColor; stroke-width: 2.2; stroke-linejoin: round; }
  .shade { fill: var(--paper-3); }
  .accent { fill: var(--vermilion); }
  .accent-line { fill: none; stroke: var(--vermilion); stroke-width: 2.6; stroke-linecap: round; }
  .gold { fill: var(--mustard); }
  .sage { fill: var(--sage); }
  .ink { fill: currentColor; }
  .label { fill: currentColor; font: 700 11px var(--mono, monospace); }
  .label-sm { fill: currentColor; font: 600 8.5px var(--mono, monospace); opacity: .75; }
  .on-accent { fill: var(--on-accent); font: 700 10px var(--mono, monospace); }
`;

/** Ce qu'on voit et entend dans chaque partie, en une image. Décorative : le texte à côté décrit la partie. */
@Component({
  selector: 'app-tx-part-art',
  styles: ART_STYLES,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 160 100" focusable="false">
      @switch (part()) {
        @case (1) {
          <rect class="paper" x="8" y="10" width="92" height="70" rx="4" />
          <rect class="shade" x="14" y="16" width="80" height="58" rx="2" />
          <circle class="ink" cx="44" cy="36" r="7" />
          <path class="ink" d="M31 62c1-11 6-17 13-17s12 6 13 17z" />
          <rect class="gold" x="22" y="60" width="64" height="5" rx="1.5" />
          <path class="tx-stroke" d="M64 52h16l-3 8H67z" />
          <path class="tx-stroke" d="M118 40h6l8-7v34l-8-7h-6z" />
          <path class="accent-line" d="M139 42c4 5 4 11 0 16M146 36c7 9 7 19 0 28" />
          <text class="label-sm" x="112" y="90">A B C D</text>
        }
        @case (2) {
          <path class="paper" d="M12 14h70a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H38l-12 10V52H12a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8z" />
          <text class="label" x="38" y="39" font-size="20">?</text>
          @for (o of ['A', 'B', 'C']; track o; let i = $index) {
            <rect [class]="i === 1 ? 'accent' : 'paper'" [attr.x]="98" [attr.y]="14 + i * 26" width="52" height="20" rx="10" />
            <text [class]="i === 1 ? 'on-accent' : 'label'" [attr.x]="120" [attr.y]="28 + i * 26">{{ o }}</text>
          }
        }
        @case (3) {
          <circle class="ink" cx="20" cy="30" r="8" /><path class="ink" d="M7 56c1-10 6-15 13-15s12 5 13 15z" />
          <circle class="ink" cx="62" cy="30" r="8" /><path class="ink" d="M49 56c1-10 6-15 13-15s12 5 13 15z" />
          <rect class="gold" x="30" y="8" width="26" height="10" rx="5" />
          <rect class="shade" x="6" y="74" width="72" height="8" rx="4" />
          <rect class="paper" x="96" y="12" width="56" height="76" rx="3" />
          @for (q of [0, 1, 2]; track q) {
            <circle class="accent" cx="104" [attr.cy]="28 + q * 22" r="3" />
            <path class="thin" [attr.d]="'M111 ' + (28 + q * 22) + 'h34M111 ' + (35 + q * 22) + 'h24'" />
          }
        }
        @case (4) {
          <circle class="ink" cx="26" cy="32" r="9" /><path class="ink" d="M10 62c1-12 7-18 16-18s15 6 16 18z" />
          <path class="tx-stroke" d="M40 40l8-4v14l-8-4z" />
          <path class="accent-line" d="M54 36c3 4 3 10 0 14M60 31c6 7 6 17 0 24" />
          <rect class="shade" x="8" y="72" width="70" height="8" rx="4" />
          <rect class="paper" x="96" y="12" width="56" height="76" rx="3" />
          @for (q of [0, 1, 2]; track q) {
            <circle class="accent" cx="104" [attr.cy]="28 + q * 22" r="3" />
            <path class="thin" [attr.d]="'M111 ' + (28 + q * 22) + 'h34M111 ' + (35 + q * 22) + 'h24'" />
          }
        }
        @case (5) {
          <rect class="paper" x="6" y="16" width="148" height="34" rx="4" />
          <path class="thin" d="M16 33h30M98 33h44" />
          <rect class="gold" x="52" y="26" width="40" height="14" rx="3" />
          <path class="tx-stroke" d="M58 36h28" />
          @for (o of ['A', 'B', 'C', 'D']; track o; let i = $index) {
            <rect [class]="i === 2 ? 'accent' : 'paper'" [attr.x]="8 + i * 38" y="62" width="32" height="22" rx="11" />
            <text [class]="i === 2 ? 'on-accent' : 'label'" [attr.x]="20 + i * 38" y="77">{{ o }}</text>
          }
        }
        @case (6) {
          <rect class="paper" x="20" y="6" width="120" height="88" rx="4" />
          <path class="thin" d="M32 20h96M32 30h40M104 30h24M32 40h96M32 50h96M32 60h22M84 60h44M32 70h96M32 80h60" />
          <rect class="gold" x="76" y="25" width="24" height="10" rx="2" />
          <rect class="gold" x="58" y="55" width="22" height="10" rx="2" />
          <rect class="accent" x="96" y="75" width="32" height="10" rx="2" />
        }
        @case (7) {
          <rect class="paper" x="10" y="20" width="70" height="72" rx="4" transform="rotate(-6 45 56)" />
          <rect class="paper" x="44" y="12" width="70" height="76" rx="4" />
          <text class="label" x="52" y="30">&#64;</text>
          <path class="thin" d="M64 26h40M52 40h54M52 48h54M52 56h40M52 64h50M52 72h30" />
          <path class="paper" d="M112 46h38a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6h-24l-9 8v-8h-5a6 6 0 0 1-6-6V52a6 6 0 0 1 6-6z" />
          <path class="accent-line" d="M118 58h26M118 66h16" />
        }
      }
    </svg>
  `,
})
export class ToeicPartArtComponent {
  part = input.required<number>();
}

/**
 * Les trois façons de travailler, en une image chacune : un cours (livre annoté), une question corrigée aussitôt, un
 * examen (feuille de réponses et chronomètre). Décoratives : le titre à côté dit où mène le lien.
 */
@Component({
  selector: 'app-tx-intent-art',
  styles: ART_STYLES,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 160 100" focusable="false">
      @switch (kind()) {
        @case ('learn') {
          <path class="paper" d="M80 18c-16-8-40-9-62-4v72c22-5 46-4 62 4z" />
          <path class="paper" d="M80 18c16-8 40-9 62-4v72c-22-5-46-4-62 4z" />
          <path class="thin" d="M28 30c14-2 30-1 42 3M28 42c14-2 30-1 42 3M28 66c14-2 30-1 42 3" />
          <rect class="gold" x="27" y="50" width="44" height="9" rx="2" transform="rotate(4 49 54)" />
          <path class="thin" d="M90 33c12-4 28-5 42-3M90 45c12-4 28-5 42-3M90 57c12-4 28-5 42-3M90 69c12-4 20-4 30-3" />
          <path class="accent-line" d="M124 64l5 6 10-14" />
        }
        @case ('profile') {
          <rect class="paper" x="14" y="10" width="132" height="80" rx="6" />
          <circle class="shade" cx="48" cy="44" r="18" />
          <circle class="ink" cx="48" cy="38" r="7" />
          <path class="ink" d="M36 58c1-8 6-12 12-12s11 4 12 12z" />
          <rect class="shade" x="80" y="28" width="52" height="7" rx="3.5" />
          <rect class="accent" x="80" y="28" width="34" height="7" rx="3.5" />
          <rect class="shade" x="80" y="44" width="52" height="7" rx="3.5" />
          <rect class="gold" x="80" y="44" width="42" height="7" rx="3.5" />
          <rect class="shade" x="80" y="60" width="52" height="7" rx="3.5" />
          <rect class="sage" x="80" y="60" width="24" height="7" rx="3.5" />
          <path class="thin" d="M28 76h40" />
        }
        @case ('practice') {
          <rect class="paper" x="14" y="8" width="132" height="84" rx="6" />
          <path class="thin" d="M26 24h70M26 32h46" />
          @for (o of ['A', 'B', 'C']; track o; let i = $index) {
            <rect [class]="i === 1 ? 'sage' : 'shade'" x="26" [attr.y]="44 + i * 15" width="96" height="11" rx="5.5" />
            <text [class]="i === 1 ? 'on-accent' : 'label-sm'" x="31" [attr.y]="52.5 + i * 15">{{ o }}</text>
          }
          <circle class="sage" cx="134" cy="64" r="9" />
          <path d="M129.5 64l3 3 6-7" fill="none" stroke="var(--on-sage)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        }
        @default {
          <rect class="paper" x="12" y="8" width="88" height="86" rx="4" />
          @for (row of [0, 1, 2, 3]; track row) {
            @for (o of [0, 1, 2, 3]; track o) {
              <circle [attr.cx]="30 + o * 17" [attr.cy]="26 + row * 18" r="5.5" [class]="(row + o * 3) % 4 === 1 ? 'ink' : 'paper'" />
            }
          }
          <circle class="paper" cx="126" cy="58" r="24" />
          <rect class="ink" x="121" y="26" width="10" height="6" rx="1.5" />
          <path class="tx-stroke" d="M126 58V44" />
          <path class="accent-line" d="M126 58l10 7" />
        }
      }
    </svg>
  `,
})
export class ToeicIntentArtComponent {
  kind = input.required<'profile' | 'learn' | 'practice' | 'test'>();
}

/** Feuille de réponses de la version papier : cases A à D à noircir au crayon, une ligne par question. */
@Component({
  selector: 'app-tx-answer-sheet-art',
  styles: ART_STYLES,
  // Sans texte alternatif, l'illustration est décorative : masquée aux lecteurs d'écran.
  host: { '[attr.role]': "label() ? 'img' : null", '[attr.aria-label]': 'label() || null', '[attr.aria-hidden]': "label() ? null : 'true'" },
  template: `
    <svg viewBox="0 0 220 170" focusable="false">
      <rect class="paper" x="10" y="8" width="170" height="154" rx="4" />
      <rect class="shade" x="20" y="18" width="150" height="22" rx="2" />
      <path class="thin" d="M28 26h50M28 33h70" />
      @for (b of [0, 1, 2, 3, 4, 5]; track b) { <rect class="paper" [attr.x]="110 + b * 9" y="24" width="7" height="10" rx="1" /> }
      @for (row of rows; track row.n) {
        <text class="label-sm" x="22" [attr.y]="row.y + 4">{{ row.n }}</text>
        @for (o of ['A', 'B', 'C', 'D']; track o; let i = $index) {
          <circle [attr.cx]="52 + i * 22" [attr.cy]="row.y" r="6.5" [class]="row.filled === i ? 'ink' : 'paper'" />
          @if (row.filled !== i) { <text class="label-sm" [attr.x]="49.5 + i * 22" [attr.y]="row.y + 3">{{ o }}</text> }
        }
      }
      <g transform="rotate(32 170 120)">
        <rect class="gold" x="150" y="60" width="12" height="80" rx="2" />
        <path class="paper" d="M150 140h12l-6 16z" />
        <path class="ink" d="M154.5 151h3l-1.5 5z" />
        <rect class="accent" x="150" y="52" width="12" height="10" rx="2" />
      </g>
    </svg>
  `,
})
export class ToeicAnswerSheetArtComponent {
  label = input('');
  readonly rows = [
    { n: 1, y: 56, filled: 2 }, { n: 2, y: 76, filled: 0 }, { n: 3, y: 96, filled: 3 }, { n: 4, y: 116, filled: -1 }, { n: 5, y: 136, filled: 1 },
  ];
}

/** Sur la table, le jour de l'examen : pièce d'identité, livret, feuille de réponses, crayon, gomme, casque. */
@Component({
  selector: 'app-tx-desk-art',
  styles: ART_STYLES,
  // Sans texte alternatif, l'illustration est décorative : masquée aux lecteurs d'écran.
  host: { '[attr.role]': "label() ? 'img' : null", '[attr.aria-label]': 'label() || null', '[attr.aria-hidden]': "label() ? null : 'true'" },
  template: `
    <svg viewBox="0 0 260 150" focusable="false">
      <rect class="shade" x="4" y="20" width="252" height="124" rx="8" />
      <!-- livret de questions -->
      <rect class="paper" x="18" y="34" width="70" height="92" rx="3" />
      <rect class="accent" x="18" y="34" width="70" height="16" rx="3" />
      <path class="thin" d="M28 62h50M28 70h50M28 78h36M28 92h50M28 100h44" />
      <!-- feuille de réponses -->
      <rect class="paper" x="100" y="30" width="70" height="98" rx="3" />
      @for (r of [0, 1, 2, 3, 4, 5]; track r) {
        @for (c of [0, 1, 2, 3]; track c) {
          <circle [attr.cx]="116 + c * 13" [attr.cy]="48 + r * 13" r="4" [class]="(r + c * 3) % 4 === 0 ? 'ink' : 'paper'" />
        }
      }
      <!-- crayon et gomme -->
      <g transform="rotate(-8 210 124)"><rect class="gold" x="182" y="120" width="52" height="8" rx="2" /><path class="paper" d="M234 120l10 4-10 4z" /></g>
      <rect class="paper" x="184" y="132" width="22" height="9" rx="3" />
      <!-- pièce d'identité -->
      <rect class="paper" x="184" y="34" width="58" height="36" rx="4" />
      <rect class="shade" x="190" y="40" width="16" height="20" rx="2" />
      <circle class="ink" cx="198" cy="47" r="4" /><path class="ink" d="M191 59c1-5 3-7 7-7s6 2 7 7z" />
      <path class="thin" d="M212 46h24M212 53h18M212 60h22" />
      <!-- casque -->
      <path class="tx-stroke" d="M196 98c0-13 8-20 20-20s20 7 20 20" />
      <rect class="ink" x="190" y="94" width="10" height="16" rx="4" />
      <rect class="ink" x="232" y="94" width="10" height="16" rx="4" />
    </svg>
  `,
})
export class ToeicDeskArtComponent {
  label = input('');
}
