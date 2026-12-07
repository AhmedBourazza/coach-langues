import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GAMES, GameId, GamesOverview, GamesService, gameText } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';

/**
 * Espace Jeux : une carte par jeu qui dit, avant d'y entrer, le principe, ce qu'on y fait, l'objectif et les
 * compétences travaillées, avec la durée et le meilleur score.
 */
@Component({
  selector: 'app-games',
  imports: [RouterLink, IconComponent],
  styles: [`
    :host { display: block; max-width: 1080px; margin: 0 auto; }
    .gh-head { margin-bottom: 24px; }
    .gh-head h1 { margin: 0; font-family: var(--display); font-size: clamp(2rem, 5vw, 3rem); display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .gh-head p { margin: 4px 0 0; color: var(--ink-soft); }
    .gh-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 20px; }
    .gh-card { display: grid; grid-template-rows: auto 1fr; border-radius: 22px; overflow: hidden; border: 1.5px solid var(--ink); background: var(--paper-2);
      color: inherit; text-decoration: none; box-shadow: 5px 5px 0 var(--g1); transition: transform .2s cubic-bezier(.3, 1.4, .5, 1), box-shadow .2s;
      animation: gh-in .45s ease both; }
    .gh-card:hover, .gh-card:focus-visible { transform: translateY(-4px); box-shadow: 8px 9px 0 var(--g1); }
    @keyframes gh-in { from { opacity: 0; transform: translateY(14px); } }
    .gh-art { position: relative; display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: 18px 18px 14px; min-height: 108px; color: var(--on-accent);
      background: radial-gradient(circle at 85% 20%, rgba(255,255,255,.25), transparent 45%), linear-gradient(135deg, var(--gd), var(--g2)); }
    .gh-icon { width: 58px; height: 58px; border-radius: 18px; display: grid; place-items: center; background: rgba(255,255,255,.2); border: 2px solid rgba(255,255,255,.55);
      transition: transform .3s cubic-bezier(.3, 1.6, .5, 1); }
    .gh-card:hover .gh-icon { transform: rotate(-10deg) scale(1.08); }
    .gh-title { font-family: var(--display); font-size: 1.45rem; line-height: 1.1; flex: 1; text-shadow: 0 2px 0 rgba(0,0,0,.18); }
    .gh-badges { position: absolute; top: 12px; inset-inline-end: 12px; display: flex; gap: 6px; }
    .gh-badges span { padding: 2px 10px; border-radius: var(--radius-pill); font-size: .78rem; font-weight: 800; background: rgba(0,0,0,.28); }
    .gh-badges .new { font-family: var(--hand); font-size: 1.15rem; background: var(--mustard); color: var(--on-mustard); transform: rotate(5deg); box-shadow: 2px 2px 0 var(--ink); }
    .gh-body { display: grid; gap: 10px; padding: 16px 18px 18px; align-content: start; }
    .gh-tag { margin: 0; font-weight: 700; font-size: 1.02rem; }
    .gh-facts { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; font-size: .9rem; }
    .gh-facts dt { font-family: var(--mono); font-size: .68rem; letter-spacing: .06em; text-transform: uppercase; color: var(--g1); padding-top: 3px; white-space: nowrap; }
    .gh-facts dd { margin: 0; color: var(--ink-soft); }
    .gh-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .gh-chips span { padding: 2px 10px; border-radius: var(--radius-pill); font-size: .78rem; font-weight: 700; background: color-mix(in srgb, var(--g2) 20%, transparent); }
    .gh-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 2px; font-size: .88rem; }
    .gh-play { font-weight: 800; color: var(--g1); }
    .gh-card.featured { grid-column: span 2; grid-template-rows: none; grid-template-columns: 1fr 1.25fr; }
    .gh-card.featured .gh-art { flex-direction: column; align-items: flex-start; justify-content: flex-end; min-height: 230px; }
    .gh-card.featured .gh-icon { width: 76px; height: 76px; } .gh-card.featured .gh-title { font-size: 2rem; flex: none; }
    @media (max-width: 700px) {
      .gh-grid { grid-template-columns: 1fr; gap: 16px; }
      .gh-card.featured { grid-column: auto; grid-template-columns: 1fr; } .gh-card.featured .gh-art { min-height: 130px; } .gh-card.featured .gh-title { font-size: 1.6rem; }
    }
    @media (prefers-reduced-motion: reduce) { .gh-card { animation: none; transition: none; } }
  `],
  template: `
    <header class="gh-head">
      <h1>{{ i18n.t('games.title') }} <span class="vibe-sticker" aria-hidden="true">{{ i18n.t('games.sticker') }}</span></h1>
      <p>{{ i18n.t('games.sub') }}</p>
    </header>
    @if (error()) { <p class="error">{{ error() }}</p> }

    <div class="gh-grid">
      @for (g of games; track g.id; let i = $index) {
        <a [class]="'gh-card g-' + g.id" [class.featured]="i === 0" [routerLink]="['/jeux', g.route]" [style.animation-delay.ms]="i * 50">
          <div class="gh-art">
            <span class="gh-icon" aria-hidden="true"><app-icon [name]="g.icon" [size]="i === 0 ? 40 : 30" /></span>
            <strong class="gh-title">{{ i18n.t(t(g.id, 'title')) }}</strong>
            <span class="gh-badges">
              @if (g.id === 'voicemail') { <span class="new">{{ i18n.t('games.new') }}</span> }
              @if (best(g.id) !== null) { <span>🏆 {{ best(g.id) }}</span> }
            </span>
          </div>
          <div class="gh-body">
            <p class="gh-tag">{{ i18n.t(t(g.id, 'tagline')) }}</p>
            <dl class="gh-facts">
              <dt>{{ i18n.t('games.youDo') }}</dt><dd>{{ i18n.t(t(g.id, 'do')) }}</dd>
              <dt>{{ i18n.t('games.goal') }}</dt><dd>{{ i18n.t(t(g.id, 'goal')) }}</dd>
            </dl>
            <div class="gh-chips">
              @for (s of g.skills; track s) { <span>{{ i18n.t(s) }}</span> }
            </div>
            <div class="gh-foot">
              <span class="muted">≈ {{ i18n.t('games.minutes', { n: g.minutes }) }}@if (played(g.id); as n) { · {{ i18n.t('games.played', { n }) }} }</span>
              <span class="gh-play" aria-hidden="true">{{ i18n.t('games.play') }} →</span>
            </div>
          </div>
        </a>
      }
    </div>
  `,
})
export class GamesPage implements OnInit {
  private service = inject(GamesService);
  i18n = inject(I18n);
  data = signal<GamesOverview | null>(null);
  error = signal<string | null>(null);
  games = GAMES;
  t = gameText;

  async ngOnInit() {
    try { this.data.set(await this.service.overview()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  best = (id: GameId) => this.data()?.games.find(g => g.game === id)?.best ?? null;
  played = (id: GameId) => this.data()?.games.find(g => g.game === id)?.played || null;
}
