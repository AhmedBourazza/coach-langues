import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DetectiveRound, FinishResult, GamesService, Token, tokenize } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { GameEndComponent } from './game-end.component';

/**
 * Détective des fautes : 3 ou 4 courts textes contenant chacun 2-3 fautes cachées.
 * On touche les mots fautifs ; chaque faute trouvée rapporte des points, chaque mot correct touché en retire.
 */
@Component({
  selector: 'app-game-detective',
  imports: [RouterLink, IconComponent, GameEndComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="search" [size]="26" /> {{ i18n.t('games.detective') }}</h1>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (end(); as r) {
        <app-game-end [result]="r" (replay)="start()" />
      } @else if (round(); as rd) {
        @let t = rd.texts[index()];
        <div class="gm-progress">
          <span class="eyebrow">{{ i18n.t('games.text', { pos: index() + 1, total: rd.texts.length }) }}</span>
          <span class="gm-points">{{ found().size }}/{{ t.errors.length }} · {{ i18n.t('games.misses', { n: misses() }) }}</span>
        </div>
        <div class="progress"><span [style.width.%]="index() / rd.texts.length * 100"></span></div>
        <p class="muted">{{ i18n.t('games.detectiveHelp', { n: t.errors.length }) }}</p>

        <div class="gm-doc">
          <span class="eyebrow" dir="auto">{{ t.title }}</span>
          <p class="gm-text">
            @for (tok of tokens(); track $index) {
              @if (tok.word) {
                <button type="button" class="gm-word"
                        [class.found]="tok.error !== null && (found().has(tok.error) || revealed())"
                        [class.missed]="missedTokens().has($index)"
                        [disabled]="done() || (tok.error !== null && found().has(tok.error)) || missedTokens().has($index)"
                        (click)="tap($index, tok)">{{ tok.text }}</button>
              } @else { <span>{{ tok.text }}</span> }
            }
          </p>
        </div>

        <ul class="gm-found">
          @for (e of t.errors; track $index) {
            @if (found().has($index) || revealed()) {
              <li [class.revealed]="!found().has($index)">
                <p><s>{{ e.wrong }}</s> <app-icon name="send" [size]="14" /> <strong>{{ e.right }}</strong></p>
                <p class="why" dir="auto">{{ e.explanation }}</p>
              </li>
            }
          }
        </ul>

        <div class="ex-actions">
          @if (!done()) {
            <button type="button" class="secondary" (click)="revealed.set(true)">{{ i18n.t('games.reveal') }}</button>
          } @else {
            <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.texts.length ? i18n.t('games.next') : i18n.t('games.seeScore') }}</button>
          }
        </div>
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span><p class="muted">{{ i18n.t('games.preparing') }}</p></div>
      }
    </div>
  `,
})
export class GameDetectivePage implements OnInit {
  private games = inject(GamesService);
  i18n = inject(I18n);

  round = signal<DetectiveRound | null>(null);
  index = signal(0);
  found = signal(new Set<number>());
  missedTokens = signal(new Set<number>());
  revealed = signal(false);
  end = signal<FinishResult | null>(null);
  error = signal<string | null>(null);
  private points = 0;
  private maxPoints = 0;

  tokens = computed<Token[]>(() => {
    const t = this.round()?.texts[this.index()];
    return t ? tokenize(t.text, t.errors) : [];
  });
  misses = computed(() => this.missedTokens().size);
  done = computed(() => {
    const t = this.round()?.texts[this.index()];
    return !!t && (this.revealed() || this.found().size === t.errors.length);
  });

  ngOnInit() { this.start(); }

  async start() {
    this.round.set(null); this.end.set(null); this.error.set(null);
    this.index.set(0); this.points = 0; this.maxPoints = 0;
    this.resetText();
    try {
      const rd = await this.games.startDetective();
      this.maxPoints = rd.texts.reduce((s, t) => s + t.errors.length, 0);
      this.round.set(rd);
    } catch (e) { this.error.set(apiError(e)); }
  }

  /** Mot fautif : faute trouvée (+1). Mot correct : erreur de détective (−0,5). */
  tap(i: number, tok: Token) {
    if (tok.error !== null) {
      this.found.update(s => new Set(s).add(tok.error!));
      this.points += 1;
    } else {
      this.missedTokens.update(s => new Set(s).add(i));
      this.points -= 0.5;
    }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    if (this.index() + 1 < rd.texts.length) {
      this.index.update(i => i + 1);
      this.resetText();
      return;
    }
    const score = Math.max(0, Math.round((this.points / Math.max(1, this.maxPoints)) * 100));
    try { this.end.set(await this.games.finish('detective', rd.id, score)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  private resetText() {
    this.found.set(new Set());
    this.missedTokens.set(new Set());
    this.revealed.set(false);
  }
}
