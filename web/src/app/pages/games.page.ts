import { CostComponent } from '../core/credits';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GameId, GamesOverview, GamesService } from '../core/games';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';

/** Espace Jeux : une carte par jeu, avec le meilleur score. */
@Component({
  selector: 'app-games',
  imports: [RouterLink, IconComponent, CostComponent],
  template: `
    <div class="gm">
      <header class="gm-head">
        <h1>{{ i18n.t('games.title') }}</h1>
        <p class="muted">{{ i18n.t('games.sub') }}</p>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="gm-grid">
        @for (g of games; track g.id) {
          <a class="gm-card" [class]="'gm-card ' + g.id" [routerLink]="['/jeux', g.route]">
            <span class="gm-art" aria-hidden="true"><app-icon [name]="g.icon" [size]="40" /></span>
            <span class="gm-body">
              <strong>{{ i18n.t(g.title) }}</strong>
              <span class="muted small">{{ i18n.t(g.desc) }}</span>
              <span class="gm-meta">
                <span class="badge">{{ i18n.t(g.skill) }}</span>
                @if (g.id === 'words') { <span class="cost">{{ i18n.t('credits.freeShort') }}</span> }
                @else { <app-cost action="game_start" /> }
                @if (best(g.id) !== null) { <span class="gm-best">🏆 {{ best(g.id) }}{{ g.id === 'words' ? '' : ' / 100' }}</span> }
              </span>
            </span>
          </a>
        }
      </div>
    </div>
  `,
})
export class GamesPage implements OnInit {
  private service = inject(GamesService);
  i18n = inject(I18n);
  data = signal<GamesOverview | null>(null);
  error = signal<string | null>(null);

  games: { id: GameId; route: string; icon: string; title: TextKey; desc: TextKey; skill: TextKey }[] = [
    { id: 'shadowing', route: 'repete', icon: 'repeat', title: 'games.shadowing', desc: 'games.shadowingDesc', skill: 'games.skillPronunciation' },
    { id: 'interpreter', route: 'interprete', icon: 'headset', title: 'games.interpreter', desc: 'games.interpreterDesc', skill: 'games.skillTranslate' },
    { id: 'detective', route: 'detective', icon: 'search', title: 'games.detective', desc: 'games.detectiveDesc', skill: 'games.skillGrammar' },
    { id: 'words', route: 'course', icon: 'cards', title: 'games.words', desc: 'games.wordsDesc', skill: 'games.skillMemory' },
    { id: 'whoami', route: 'qui-suis-je', icon: 'question', title: 'games.whoami', desc: 'games.whoamiDesc', skill: 'games.skillQuestions' },
    { id: 'describe', route: 'devine', icon: 'chat', title: 'games.describe', desc: 'games.describeDesc', skill: 'games.skillSpeaking' },
    { id: 'story', route: 'histoire', icon: 'book', title: 'games.story', desc: 'games.storyDesc', skill: 'games.skillWriting' },
  ];

  async ngOnInit() {
    try { this.data.set(await this.service.overview()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  best = (id: GameId) => this.data()?.games.find(g => g.game === id)?.best ?? null;
}
