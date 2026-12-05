import { Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FinishResult } from '../core/games';
import { I18n } from '../core/i18n';

/**
 * Médaille de fin de partie : score, record, meilleur score, rejouer. Chaque jeu la pose dans son propre écran de fin
 * (carte révélée, dossier classé, livre refermé…), au-dessus de son récapitulatif projeté.
 */
@Component({
  selector: 'app-game-end',
  imports: [RouterLink],
  template: `
    <div class="gm-end" [class.record]="result().record">
      <div class="gm-medal" role="img" [attr.aria-label]="result().score + unit()">
        <span class="gm-score">{{ result().score }}<small>{{ unit() }}</small></span>
      </div>
      @if (result().record) { <span class="gm-record">🏆 {{ i18n.t('games.record') }}</span> }
      @else { <p class="muted small">{{ i18n.t('games.best', { best: result().best }) }}</p> }
      <ng-content />
      <div class="gm-end-actions">
        <button type="button" class="primary" (click)="replay.emit()">{{ i18n.t('games.replay') }}</button>
        <a class="secondary" routerLink="/jeux">{{ i18n.t('games.otherGames') }}</a>
      </div>
    </div>
  `,
})
export class GameEndComponent {
  i18n = inject(I18n);
  result = input.required<FinishResult>();
  unit = input(' / 100');
  replay = output<void>();
}
