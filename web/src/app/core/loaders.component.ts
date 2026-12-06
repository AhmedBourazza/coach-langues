import { Component, computed, inject, input } from '@angular/core';
import { GameId } from './games';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';

/*
 * Indicateurs d'attente, chacun à l'image de ce qui se passe vraiment :
 * - app-writing : le partenaire écrit sa réplique (des lignes d'encre se tracent) ;
 * - app-script-loader : une conversation s'ouvre (les répliques du script apparaissent tour à tour) ;
 * - app-review-loader : la scène est relue et analysée (le stylo rouge souligne, entoure, tamponne) ;
 * - app-game-loader : une partie se prépare, dans l'univers et les couleurs du jeu.
 * Tous respectent « réduire les animations » : le dessin reste, le mouvement s'arrête.
 */

/** Le partenaire écrit : trois lignes d'encre qui se tracent l'une après l'autre. */
@Component({
  selector: 'app-writing',
  host: { role: 'status', '[attr.aria-label]': 'label()' },
  styles: [`
    :host { display: inline-grid; gap: 6px; width: 66px; padding: 7px 2px; color: inherit; vertical-align: middle; }
    i { display: block; height: 5px; border-radius: 3px; background: currentColor; transform: scaleX(0); transform-origin: left;
      animation: draw 2.4s cubic-bezier(.6, 0, .3, 1) infinite; }
    i:nth-child(2) { width: 72%; animation-delay: .35s; }
    i:nth-child(3) { width: 88%; animation-delay: .7s; }
    :host-context([dir='rtl']) i { transform-origin: right; }
    @keyframes draw { 0% { transform: scaleX(0); opacity: .6; } 30%, 78% { transform: scaleX(1); opacity: .6; } 100% { transform: scaleX(1); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { i { animation: none; transform: none; opacity: .5; } }
  `],
  template: `<i></i><i></i><i></i>`,
})
export class WritingComponent {
  label = input('');
}

/** Une conversation s'ouvre : les répliques apparaissent tour à tour, d'un côté puis de l'autre. */
@Component({
  selector: 'app-script-loader',
  host: { role: 'status', 'aria-live': 'polite' },
  styles: [`
    :host { display: grid; justify-items: center; gap: 18px; padding: 36px 16px; }
    .rows { display: grid; gap: 12px; width: min(420px, 100%); }
    .r { display: flex; align-items: flex-end; gap: 8px; opacity: 0; animation: say 3.2s ease-in-out infinite; }
    .r.me { justify-content: flex-end; }
    .r:nth-child(2) { animation-delay: .4s; } .r:nth-child(3) { animation-delay: .8s; } .r:nth-child(4) { animation-delay: 1.2s; }
    b { flex: none; width: 26px; height: 26px; border-radius: 50%; background: var(--ink); opacity: .85; }
    .me b { background: var(--vermilion); }
    i { height: 34px; border-radius: 16px 16px 16px 6px; background: var(--paper-3); }
    .me i { border-radius: 16px 16px 6px 16px; background: color-mix(in srgb, var(--ink) 80%, transparent); }
    p { margin: 0; font-family: var(--mono); font-size: .72rem; letter-spacing: .14em; text-transform: uppercase; color: var(--ink-soft); }
    @keyframes say { 0% { opacity: 0; transform: translateY(8px); } 12%, 80% { opacity: 1; transform: none; } 100% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .r { animation: none; opacity: .7; } }
  `],
  template: `
    <div class="rows" aria-hidden="true">
      <span class="r"><b></b><i style="width: 62%"></i></span>
      <span class="r me"><i style="width: 44%"></i><b></b></span>
      <span class="r"><b></b><i style="width: 54%"></i></span>
      <span class="r me"><i style="width: 34%"></i><b></b></span>
    </div>
    <p>{{ label() }}</p>
  `,
})
export class ScriptLoaderComponent {
  label = input('');
}

/** La scène est relue : le stylo rouge souligne les lignes, entoure un passage, puis le tampon tombe. */
@Component({
  selector: 'app-review-loader',
  host: { role: 'status', 'aria-live': 'polite' },
  styles: [`
    :host { display: grid; justify-items: center; gap: 18px; padding: 40px 16px; text-align: center; }
    .sheet { position: relative; width: 220px; padding: 20px 22px; border-radius: 10px; background: var(--paper-2);
      border: 1.5px solid var(--ink); box-shadow: 6px 6px 0 var(--vermilion); display: grid; gap: 14px; }
    .ln { position: relative; display: block; height: 7px; border-radius: 4px; background: var(--paper-3); }
    .ln::after { content: ''; position: absolute; inset-inline: 0; bottom: -5px; height: 2.5px; border-radius: 2px; background: var(--vermilion);
      transform: scaleX(0); transform-origin: left; animation: underline 3.6s ease-in-out infinite; }
    :host-context([dir='rtl']) .ln::after { transform-origin: right; }
    .ln:nth-child(1) { width: 92%; } .ln:nth-child(2) { width: 70%; } .ln:nth-child(3) { width: 84%; } .ln:nth-child(4) { width: 56%; }
    .ln:nth-child(2)::after { animation-delay: .5s; } .ln:nth-child(3)::after { animation-delay: 1s; } .ln:nth-child(4)::after { animation-delay: 1.5s; }
    svg { position: absolute; top: 44px; inset-inline-start: 46%; width: 76px; height: 30px; overflow: visible; }
    ellipse { fill: none; stroke: var(--vermilion); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 160; stroke-dashoffset: 160;
      animation: circle 3.6s ease-in-out infinite; }
    .stamp { position: absolute; inset-inline-end: -16px; bottom: -16px; width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center;
      border: 2.5px solid var(--sage); color: var(--sage); font-family: var(--display); font-weight: 800; font-size: 1.3rem; background: var(--paper-2);
      transform: rotate(-14deg) scale(0); opacity: 0; animation: stamp 3.6s cubic-bezier(.3, 1.6, .5, 1) infinite; }
    strong { display: block; font-family: var(--display); font-size: 1.25rem; }
    span.hint { color: var(--ink-soft); font-size: .92rem; }
    @keyframes underline { 0%, 8% { transform: scaleX(0); } 22%, 86% { transform: scaleX(1); } 100% { transform: scaleX(1); opacity: 0; } }
    @keyframes circle { 0%, 45% { stroke-dashoffset: 160; } 62%, 86% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
    @keyframes stamp { 0%, 66% { transform: rotate(-14deg) scale(1.6); opacity: 0; } 74%, 90% { transform: rotate(-14deg) scale(1); opacity: 1; } 100% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      .ln::after, ellipse, .stamp { animation: none; } .ln::after { transform: scaleX(1); } ellipse { stroke-dashoffset: 0; }
      .stamp { transform: rotate(-14deg); opacity: 1; }
    }
  `],
  template: `
    <div class="sheet" aria-hidden="true">
      <span class="ln"></span><span class="ln"></span><span class="ln"></span><span class="ln"></span>
      <svg viewBox="0 0 76 30"><ellipse cx="38" cy="15" rx="35" ry="12" /></svg>
      <span class="stamp">✓</span>
    </div>
    <div>
      <strong>{{ label() }}</strong>
      @if (hint()) { <span class="hint">{{ hint() }}</span> }
    </div>
  `,
})
export class ReviewLoaderComponent {
  label = input('');
  hint = input('');
}

/** Une partie se prépare : une petite scène animée dans l'univers et les couleurs du jeu. */
@Component({
  selector: 'app-game-loader',
  host: { role: 'status', 'aria-live': 'polite', '[class]': "'g-' + game()" },
  styles: [`
    :host { display: grid; justify-items: center; gap: 14px; padding: 22px 16px; border-radius: 22px; text-align: center;
      background: color-mix(in srgb, var(--g2) 12%, var(--paper-2)); border: 1.5px dashed color-mix(in srgb, var(--g1) 55%, transparent); }
    svg { width: 132px; height: 92px; overflow: visible; color: var(--g1); }
    p { margin: 0; font-weight: 700; color: var(--g1); }
    .ink { fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    .soft { fill: color-mix(in srgb, var(--g2) 30%, transparent); }
    .solid { fill: currentColor; }
    .spin { transform-box: fill-box; transform-origin: center; animation: spin 1.6s linear infinite; }
    .blink { animation: blink 1s steps(2, start) infinite; }
    .bob { transform-box: fill-box; transform-origin: center; animation: bob 1.4s ease-in-out infinite; }
    .sweep { animation: sweep 2.4s ease-in-out infinite alternate; }
    .travel { animation: travel 1.5s ease-in-out infinite; }
    .travel:nth-of-type(2) { animation-delay: .25s; } .travel:nth-of-type(3) { animation-delay: .5s; }
    .wave { transform-box: fill-box; transform-origin: center; animation: wave 1.1s ease-in-out infinite; }
    .echo .wave { opacity: .5; }
    .flip { transform-box: fill-box; transform-origin: left center; animation: flip 2s ease-in-out infinite; }
    .write { stroke-dasharray: 60; stroke-dashoffset: 60; animation: write 2s ease-in-out infinite; }
    .ping { transform-box: fill-box; transform-origin: center; animation: ping 1.2s ease-out infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes blink { 50% { opacity: 0; } }
    @keyframes bob { 50% { transform: translateY(-6px) rotate(-6deg); } }
    @keyframes sweep { from { transform: translateX(0); } to { transform: translateX(64px); } }
    @keyframes travel { 0% { transform: translateX(0); opacity: 0; } 20%, 80% { opacity: 1; } 100% { transform: translateX(46px); opacity: 0; } }
    @keyframes wave { 50% { transform: scaleY(.3); } }
    @keyframes flip { 0%, 20% { transform: scaleX(1); } 50% { transform: scaleX(-1); } 80%, 100% { transform: scaleX(-1); opacity: 0; } }
    @keyframes write { 0% { stroke-dashoffset: 60; } 60%, 100% { stroke-dashoffset: 0; } }
    @keyframes ping { 0% { transform: scale(.6); opacity: 1; } 100% { transform: scale(1.8); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .spin, .blink, .bob, .sweep, .travel, .wave, .flip, .write, .ping { animation: none; } .write { stroke-dashoffset: 0; } }
  `],
  template: `
    <svg viewBox="0 0 132 92" aria-hidden="true">
      @switch (game()) {
        @case ('voicemail') {
          <!-- Répondeur : la cassette tourne, le voyant « message » clignote. -->
          <rect class="soft" x="10" y="16" width="112" height="64" rx="10" />
          <rect class="ink" x="10" y="16" width="112" height="64" rx="10" />
          <g class="spin"><circle class="ink" cx="44" cy="46" r="13" /><path class="ink" d="M44 33v26M31 46h26" /></g>
          <g class="spin"><circle class="ink" cx="88" cy="46" r="13" /><path class="ink" d="M88 33v26M75 46h26" /></g>
          <path class="ink" d="M44 59h44" />
          <circle class="blink" cx="112" cy="26" r="4.5" fill="#e53935" />
        }
        @case ('whoami') {
          <!-- Personnage mystère : une silhouette, un point d'interrogation qui flotte. -->
          <circle class="soft" cx="56" cy="36" r="17" /><circle class="ink" cx="56" cy="36" r="17" />
          <path class="ink soft" d="M24 84c3-17 16-26 32-26s29 9 32 26" />
          <g class="bob"><path class="ink" d="M92 20a9 9 0 1 1 12 8c-3 1.4-4 3.4-4 6M100 42v.5" /></g>
        }
        @case ('describe') {
          <!-- Robot : antenne qui émet, yeux qui clignent. -->
          <circle class="ping ink" cx="66" cy="12" r="5" />
          <path class="ink" d="M66 17v9" />
          <rect class="soft" x="30" y="26" width="72" height="54" rx="16" /><rect class="ink" x="30" y="26" width="72" height="54" rx="16" />
          <g class="blink"><circle class="solid" cx="52" cy="50" r="6" /><circle class="solid" cx="80" cy="50" r="6" /></g>
          <path class="ink" d="M54 66h24" />
        }
        @case ('interpreter') {
          <!-- Interprète : une bulle passe d'une langue à l'autre. -->
          <path class="soft" d="M8 18h40v28H24l-10 9v-9H8z" /><path class="ink" d="M8 18h40v28H24l-10 9v-9H8z" />
          <path class="soft" d="M124 40H84v28h24l10 9v-9h6z" /><path class="ink" d="M124 40H84v28h24l10 9v-9h6z" />
          <circle class="travel solid" cx="56" cy="44" r="3.5" />
          <circle class="travel solid" cx="56" cy="44" r="3.5" />
          <circle class="travel solid" cx="56" cy="44" r="3.5" />
        }
        @case ('detective') {
          <!-- Détective : la loupe balaie le texte à la recherche des fautes. -->
          <path class="ink" d="M12 22h108M12 40h92M12 58h104M12 76h70" opacity=".45" />
          <g class="sweep"><circle class="soft" cx="34" cy="44" r="18" /><circle class="ink" cx="34" cy="44" r="18" /><path class="ink" d="M47 57l14 14" /></g>
        }
        @case ('shadowing') {
          <!-- Répète : la phrase, puis son écho. -->
          <g>@for (x of bars; track x; let i = $index) { <rect class="wave solid" [attr.x]="x" [attr.y]="26 - heights[i] / 2" width="6" [attr.height]="heights[i]" rx="3" [style.animation-delay.s]="i * .08" /> }</g>
          <g class="echo">@for (x of bars; track x; let i = $index) { <rect class="wave solid" [attr.x]="x" [attr.y]="68 - heights[i] / 2" width="6" [attr.height]="heights[i]" rx="3" [style.animation-delay.s]="0.55 + i * .08" /> }</g>
        }
        @default {
          <!-- Histoire : le livre s'ouvre, une page tourne, la plume écrit. -->
          <path class="soft" d="M66 24c-14-8-34-10-54-6v58c20-4 40-2 54 6 14-8 34-10 54-6V18c-20-4-40-2-54 6z" />
          <path class="ink" d="M66 24c-14-8-34-10-54-6v58c20-4 40-2 54 6 14-8 34-10 54-6V18c-20-4-40-2-54 6zM66 24v58" />
          <path class="flip ink" d="M66 24c10-6 26-8 42-6v50c-16-2-32 0-42 6" />
          <path class="write ink" d="M22 40h30M22 52h26M22 64h22" />
        }
      }
    </svg>
    <p>{{ i18n.t(text()) }}</p>
  `,
})
export class GameLoaderComponent {
  i18n = inject(I18n);
  game = input.required<GameId>();
  text = computed(() => `game.${this.game()}.loading` as TextKey);
  bars = [14, 26, 38, 50, 62, 74, 86, 98, 110];
  heights = [16, 26, 34, 22, 30, 18, 28, 20, 12];
}
