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
  imports: [RouterLink, IconComponent],
  template: `
    <div class="gm vibe">
      <header class="vibe-head">
        <h1>{{ i18n.t('games.title') }} <span class="vibe-sticker" aria-hidden="true">{{ i18n.t('games.sticker') }}</span></h1>
        <p class="page-sub">{{ i18n.t('games.sub') }}</p>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="vibe-grid">
        @for (g of games; track g.id; let i = $index) {
          <a [class]="'vibe-card ' + g.id" [class.featured]="i === 0" [routerLink]="['/jeux', g.route]">
            <span class="vibe-icon" aria-hidden="true"><app-icon [name]="g.icon" [size]="i === 0 ? 34 : 26" /></span>
            @if (i === 0) { <span class="vibe-new" aria-hidden="true">{{ i18n.t('games.new') }}</span> }
            @if (best(g.id) !== null) { <span class="vibe-best">🏆 {{ best(g.id) }}</span> }
            <strong class="vibe-title">{{ i18n.t(g.title) }}</strong>
            <span class="vibe-desc">{{ i18n.t(g.desc) }}</span>
            <span class="vibe-play" aria-hidden="true">{{ i18n.t('games.play') }} →</span>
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
