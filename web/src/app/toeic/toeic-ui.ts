import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { Mode, ScoreRange, tk } from './toeic';

const MODE_ICON: Record<Mode, string> = {
  learn: 'book', practice: 'target', review: 'repeat', assess: 'question', mock: 'trophy', stats: 'chart',
};

/** Bandeau de mode : l'apprenant sait toujours s'il apprend, s'entraîne, révise, s'évalue ou passe un examen blanc. */
@Component({
  selector: 'app-toeic-mode',
  imports: [IconComponent],
  host: { class: 'tx-mode', '[attr.data-mode]': 'mode()' },
  template: `
    <span class="tx-mode-icon" aria-hidden="true"><app-icon [name]="icon()" [size]="16" /></span>
    <span class="tx-mode-name">{{ i18n.t(tk('toeic.mode.' + mode())) }}</span>
    @if (detail()) { <span class="tx-mode-detail">{{ detail() }}</span> }
  `,
})
export class ToeicModeComponent {
  mode = input.required<Mode>();
  detail = input<string | null>(null);
  i18n = inject(I18n);
  protected tk = tk;
  icon = computed(() => MODE_ICON[this.mode()]);
}

/**
 * Retour vers la page parente : « Mon parcours » par défaut, « Mon niveau » pour ses sous-pages. Le module n'a pas
 * d'onglets : on part de « Mon parcours » vers une intention (apprendre, pratiquer, se tester) et on y revient.
 */
@Component({
  selector: 'app-tx-back',
  imports: [RouterLink, IconComponent],
  template: `<a [routerLink]="to()" class="tx-crumb"><app-icon class="tx-flip" name="back" [size]="16" /> {{ i18n.t(tk(label())) }}</a>`,
})
export class ToeicBackComponent {
  to = input('/toeic');
  label = input('toeic.nav.home');
  i18n = inject(I18n);
  protected tk = tk;
}

/**
 * En-tête commun à toutes les pages du module : retour vers l'espace parent, surtitre, titre et une phrase qui dit à
 * quoi sert la page. L'illustration éventuelle se place à droite (attribut art).
 */
@Component({
  selector: 'app-tx-top',
  imports: [RouterLink, IconComponent],
  host: { class: 'tx-top', '[attr.data-space]': 'space()' },
  template: `
    <div class="tx-top-text">
      @if (back(); as b) {
        <a [routerLink]="b" [queryParams]="backQuery()" class="tx-crumb"><app-icon class="tx-flip" name="back" [size]="16" /> {{ backLabel() }}</a>
      }
      @if (eyebrow()) { <p class="eyebrow">{{ eyebrow() }}</p> }
      <h1>{{ heading() }}</h1>
      @if (lead()) { <p class="tx-lead">{{ lead() }}</p> }
      <ng-content />
    </div>
    <ng-content select="[art]" />
  `,
})
export class ToeicTopComponent {
  back = input<string | null>(null);
  backQuery = input<Record<string, string> | null>(null);
  backLabel = input('');
  eyebrow = input<string | null>(null);
  heading = input.required<string>();
  lead = input<string | null>(null);
  space = input<string | null>(null);
}

/** Barre de progression étiquetée (maîtrise, réussite). value null : pas encore assez de réponses. */
@Component({
  selector: 'app-tx-bar',
  template: `
    <span class="tx-bar" [class.weak]="weak()" [class.empty]="value() === null" role="img" [attr.aria-label]="label() + ' : ' + (value() === null ? i18n.t('toeic.notEnough') : value() + ' %')">
      <i [style.width.%]="value() ?? 0"></i>
    </span>
  `,
})
export class ToeicBarComponent {
  value = input<number | null>(null);
  label = input('');
  weak = input(false);
  i18n = inject(I18n);
}

/** Estimation indicative : fourchette, valeur centrale et mention « non officielle ». */
@Component({
  selector: 'app-tx-score',
  template: `
    @if (range(); as r) {
      <span class="tx-score" [class.big]="big()">
        <strong>{{ r.low }}–{{ r.high }}</strong>
        @if (max()) { <span class="muted">/ {{ max() }}</span> }
      </span>
    } @else { <span class="tx-score muted">—</span> }
  `,
})
export class ToeicScoreComponent {
  range = input<ScoreRange | null>(null);
  max = input<number | null>(null);
  big = input(false);
}

/** Petite courbe des estimations (total ou section), sans bibliothèque. */
@Component({
  selector: 'app-tx-trend',
  template: `
    @if (points().length > 1) {
      <svg class="tx-trend" [attr.viewBox]="'0 0 ' + w + ' ' + h" role="img" [attr.aria-label]="label()">
        <line [attr.x1]="0" [attr.x2]="w" [attr.y1]="y(target() ?? -1)" [attr.y2]="y(target() ?? -1)" class="target" [class.hidden]="target() === null" />
        <polyline [attr.points]="line()" />
        @for (p of coords(); track $index) { <circle [attr.cx]="p.x" [attr.cy]="p.y" r="3.5" /> }
      </svg>
    }
  `,
})
export class ToeicTrendComponent {
  points = input<number[]>([]);
  max = input(990);
  target = input<number | null>(null);
  label = input('');
  readonly w = 300;
  readonly h = 80;
  y = (v: number) => (v < 0 ? -10 : this.h - 6 - (v / this.max()) * (this.h - 12));
  coords = computed(() => {
    const pts = this.points();
    const step = pts.length > 1 ? (this.w - 12) / (pts.length - 1) : 0;
    return pts.map((v, i) => ({ x: 6 + i * step, y: this.y(v) }));
  });
  line = computed(() => this.coords().map(p => `${p.x},${p.y}`).join(' '));
}
