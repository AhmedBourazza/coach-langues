import { Component, OnDestroy, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FinishResult, GamesService, WordRaceRound } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { GameEndComponent } from './game-end.component';

const DURATION = 60;

/** Course de mots : 60 secondes pour retrouver la traduction du plus de mots possible de son carnet. */
@Component({
  selector: 'app-game-words',
  imports: [RouterLink, IconComponent, GameEndComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="cards" [size]="26" /> {{ i18n.t('games.words') }}</h1>

      @if (error()) {
        <p class="error">{{ error() }}</p>
        @if (notebookEmpty()) { <a class="primary" routerLink="/scenes">{{ i18n.t('vocab.emptyCta') }}</a> }
      }

      @if (end(); as r) {
        <app-game-end [result]="r" unit=" ✓" (replay)="start()" />
      } @else if (round(); as rd) {
        @if (!running()) {
          <div class="gm-ready">
            <p>{{ i18n.t('games.wordsHelp', { s: duration }) }}</p>
            <button type="button" class="primary" (click)="go()">{{ i18n.t('games.go') }}</button>
          </div>
        } @else {
          @let item = rd.items[index() % rd.items.length];
          <div class="gm-race-top">
            <span class="gm-timer" [class.low]="left() <= 10">{{ left() }}s</span>
            <span class="gm-points">✓ {{ score() }} @if (combo() > 2) { <span class="gm-combo">×{{ combo() }}</span> }</span>
          </div>
          <div class="progress gm-time"><span [style.width.%]="left() / duration * 100"></span></div>
          <p class="gm-term" [class.flash-good]="flash() === 'good'" [class.flash-bad]="flash() === 'bad'">{{ item.term }}</p>
          <div class="gm-choices">
            @for (o of item.options; track $index) {
              <button type="button" class="ex-option" (click)="choose($index, item.answer)" dir="auto">{{ o }}</button>
            }
          </div>
        }
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span></div>
      }
    </div>
  `,
})
export class GameWordsPage implements OnDestroy {
  private games = inject(GamesService);
  i18n = inject(I18n);
  duration = DURATION;

  round = signal<WordRaceRound | null>(null);
  running = signal(false);
  index = signal(0);
  score = signal(0);
  combo = signal(0);
  left = signal(DURATION);
  flash = signal<'good' | 'bad' | null>(null);
  end = signal<FinishResult | null>(null);
  error = signal<string | null>(null);
  notebookEmpty = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() { this.start(); }
  ngOnDestroy() { this.stop(); }

  async start() {
    this.stop();
    this.round.set(null); this.end.set(null); this.error.set(null); this.notebookEmpty.set(false);
    this.running.set(false); this.index.set(0); this.score.set(0); this.combo.set(0); this.left.set(DURATION);
    try { this.round.set(await this.games.startWords()); }
    catch (e) {
      this.error.set(apiError(e));
      this.notebookEmpty.set((e as { error?: { code?: string } })?.error?.code === 'notebook_too_small');
    }
  }

  go() {
    this.running.set(true);
    this.timer = setInterval(() => {
      this.left.update(s => s - 1);
      if (this.left() <= 0) this.finish();
    }, 1000);
  }

  choose(i: number, answer: number) {
    if (i === answer) {
      this.score.update(s => s + 1);
      this.combo.update(c => c + 1);
      this.flash.set('good');
    } else {
      this.combo.set(0);
      this.flash.set('bad');
    }
    setTimeout(() => this.flash.set(null), 250);
    this.index.update(n => n + 1);
  }

  private async finish() {
    this.stop();
    const rd = this.round();
    if (!rd) return;
    try { this.end.set(await this.games.finish('words', rd.id, this.score())); }
    catch (e) { this.error.set(apiError(e)); }
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
