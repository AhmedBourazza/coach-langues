import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CostComponent } from '../core/credits';
import { GameId, GameStat, GamesService, gameInfo, gameText } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { GameLoaderComponent } from '../core/loaders.component';

/**
 * Écran de démarrage d'un jeu : ce qu'on y fait, en 3 étapes, l'objectif, les compétences, le meilleur score.
 * Rien n'est généré (ni dépensé) avant « Commencer ». Le contenu projeté s'ajoute sous les règles
 * (débuts d'histoire…) ; avec [customStart], c'est lui qui lance la partie.
 */
@Component({
  selector: 'app-game-intro',
  imports: [RouterLink, IconComponent, CostComponent, GameLoaderComponent],
  template: `
    <section class="gi" [class]="'gi g-' + game()">
      <a routerLink="/jeux" class="gi-back"><app-icon name="back" [size]="16" /> {{ i18n.t('games.title') }}</a>
      <header class="gi-hero">
        <span class="gi-emblem" aria-hidden="true"><app-icon [name]="info().icon" [size]="46" /></span>
        <div class="gi-head">
          <h1>{{ i18n.t(text('title')) }}</h1>
          <p class="gi-tagline">{{ i18n.t(text('tagline')) }}</p>
          <ul class="gi-chips">
            @for (s of info().skills; track s) { <li>{{ i18n.t(s) }}</li> }
            <li class="gi-time">≈ {{ i18n.t('games.minutes', { n: info().minutes }) }}</li>
          </ul>
        </div>
      </header>

      <ol class="gi-steps">
        <li><span>1</span>{{ i18n.t(text('step1')) }}</li>
        <li><span>2</span>{{ i18n.t(text('step2')) }}</li>
        <li><span>3</span>{{ i18n.t(text('step3')) }}</li>
      </ol>
      <p class="gi-goal"><app-icon name="target" [size]="18" /><span><strong>{{ i18n.t('games.goal') }}</strong> {{ i18n.t(text('goal')) }}</span></p>

      @if (stat(); as s) {
        @if (s.played > 0) {
          <p class="gi-best">🏆 {{ i18n.t('games.bestShort', { best: s.best ?? 0 }) }} · {{ i18n.t('games.played', { n: s.played }) }}</p>
        }
      }

      <ng-content />

      @if (busy()) {
        <!-- La partie se prépare (contenu généré pour l'apprenant) : une scène animée dans l'univers du jeu. -->
        <app-game-loader [game]="game()" />
      } @else if (!customStart()) {
        <button type="button" class="primary gi-start" (click)="start.emit()">
          {{ i18n.t('games.start') }} <app-cost action="game_start" />
        </button>
      }
    </section>
  `,
})
export class GameIntroComponent implements OnInit {
  private games = inject(GamesService);
  i18n = inject(I18n);
  game = input.required<GameId>();
  busy = input(false);
  customStart = input(false);
  start = output<void>();
  stat = signal<GameStat | null>(null);
  info = computed(() => gameInfo(this.game()));

  text = (part: 'title' | 'tagline' | 'goal' | 'step1' | 'step2' | 'step3') => gameText(this.game(), part);

  async ngOnInit() {
    try { this.stat.set((await this.games.overview()).games.find(g => g.game === this.game()) ?? null); }
    catch { /* le meilleur score est un bonus : l'écran reste utilisable sans lui */ }
  }
}
