import { Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FinishResult } from '../core/games';
import { I18n } from '../core/i18n';

/** Écran de fin de partie : score, meilleur score, record. */
@Component({
  selector: 'app-game-end',
  imports: [RouterLink],
  template: `
    <div class="gm-end" [class.record]="result().record">
      @if (result().record) { <span class="gm-record">🏆 {{ i18n.t('games.record') }}</span> }
      <span class="gm-score">{{ result().score }}<small>{{ unit() }}</small></span>
      <p class="muted">{{ i18n.t('games.best', { best: result().best }) }}</p>
      <ng-content />
      <div class="row-actions">
        <button type="button" class="primary" (click)="replay.emit()">{{ i18n.t('games.replay') }}</button>
        <a class="secondary" routerLink="/jeux">{{ i18n.t('games.back') }}</a>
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
