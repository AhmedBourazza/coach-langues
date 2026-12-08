import { Component, computed, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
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

/** Onglets du module : un par mode. */
@Component({
  selector: 'app-toeic-nav',
  imports: [RouterLink, RouterLinkActive, IconComponent],
  template: `
    <nav class="tx-nav" [attr.aria-label]="i18n.t('toeic.nav.label')">
      @for (l of links; track l.path) {
        <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: l.exact }" ariaCurrentWhenActive="page" [attr.data-mode]="l.mode">
          <app-icon [name]="l.icon" [size]="16" /><span>{{ i18n.t(tk(l.label)) }}</span>
        </a>
      }
    </nav>
  `,
})
export class ToeicNavComponent {
  i18n = inject(I18n);
  protected tk = tk;
  /** Six rubriques, dans l'ordre d'une préparation : où j'en suis, comment se passe l'examen, s'entraîner, apprendre,
   *  s'évaluer. La révision et les statistiques s'ouvrent depuis l'accueil. */
  links = [
    { path: '/toeic', label: 'toeic.nav.home', icon: 'home', mode: 'home', exact: true },
    { path: '/toeic/niveau', label: 'toeic.nav.level', icon: 'level', mode: 'stats', exact: false },
    { path: '/toeic/examen', label: 'toeic.nav.guide', icon: 'info', mode: 'learn', exact: false },
    { path: '/toeic/entrainement', label: 'toeic.nav.practice', icon: 'cards', mode: 'practice', exact: false },
    { path: '/toeic/parcours', label: 'toeic.nav.course', icon: 'book', mode: 'learn', exact: false },
    { path: '/toeic/examens', label: 'toeic.nav.exams', icon: 'trophy', mode: 'mock', exact: false },
  ];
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
