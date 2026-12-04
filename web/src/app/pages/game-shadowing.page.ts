import { Component, OnDestroy, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { CostComponent } from '../core/credits';
import { FinishResult, GamesService, ShadowingRound } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SaidWord, compareSpoken } from '../core/say-again.component';
import { SpeechService } from '../core/speech.service';
import { GameEndComponent } from './game-end.component';

/** Répète après moi (shadowing) : écouter une phrase naturelle puis la redire ; les mots mal reconnus sont surlignés. */
@Component({
  selector: 'app-game-shadowing',
  imports: [RouterLink, IconComponent, GameEndComponent, CostComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="repeat" [size]="26" /> {{ i18n.t('games.shadowing') }}</h1>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (end(); as r) {
        <app-game-end [result]="r" unit="%" (replay)="start()" />
      } @else if (round(); as rd) {
        @if (index() < 0) {
          <div class="gm-ready">
            <p>{{ i18n.t('shadow.help') }}</p>
            <button type="button" class="primary" (click)="next()">{{ i18n.t('games.go') }}</button>
          </div>
        } @else {
          @let line = rd.lines[index()];
          <p class="muted small">{{ index() + 1 }} / {{ rd.lines.length }}</p>
          <div class="progress"><span [style.width.%]="(index() + 1) / rd.lines.length * 100"></span></div>
          <div class="shadow-card">
            @if (result(); as r) {
              <p class="say-result shadow-line" dir="auto">
                @for (w of r.words; track $index) {
                  @if (w.ok) { <span class="w ok">{{ w.word }}</span> }
                  @else { <button type="button" class="w miss" (click)="play(w.word)">{{ w.word }}</button> }
                  {{ ' ' }}
                }
              </p>
              <p class="say-verdict" [class.good]="r.score >= 90"><strong>{{ r.score }}%</strong>
                {{ r.score >= 90 ? i18n.t('say.great') : r.score >= 60 ? i18n.t('say.almost') : i18n.t('say.retry') }}</p>
            } @else {
              <p class="shadow-line" dir="auto">{{ line.text }}</p>
            }
            <p class="muted small" dir="auto">{{ line.translation }}</p>
          </div>
          <div class="row-actions shadow-actions">
            <button type="button" class="secondary" (click)="play(line.text)">
              @if (speech.preparingText() === line.text) { <span class="spinner sm" aria-hidden="true"></span> } @else { <app-icon [name]="speech.speakingText() === line.text ? 'stop' : 'volume'" [size]="18" /> } {{ i18n.t('shadow.listen') }}
            </button>
            <button type="button" class="primary" [disabled]="speech.listening() || speech.transcribing()" (click)="repeat(line.text)">
              <app-icon name="mic" [size]="18" /> {{ i18n.t('shadow.repeat') }} <app-cost action="transcribe" />
            </button>
            @if (result()) {
              <button type="button" class="secondary" (click)="next()">
                {{ index() + 1 < rd.lines.length ? i18n.t('shadow.next') : i18n.t('shadow.finish') }}
              </button>
            }
          </div>
        }
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span></div>
      }
    </div>
  `,
})
export class GameShadowingPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<ShadowingRound | null>(null);
  index = signal(-1);
  result = signal<{ words: SaidWord[]; score: number } | null>(null);
  end = signal<FinishResult | null>(null);
  error = signal<string | null>(null);
  /** Meilleur score de chaque phrase (on peut réessayer). */
  private best: number[] = [];

  constructor() { this.start(); }
  ngOnDestroy() { this.speech.stopSpeaking(); }

  async start() {
    this.round.set(null); this.end.set(null); this.error.set(null); this.result.set(null);
    this.index.set(-1); this.best = [];
    try { this.round.set(await this.games.startShadowing()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  play(text: string) {
    if (this.speech.speakingText() === text) { this.speech.stopSpeaking(); return; }
    this.speech.speak(text, this.round()?.language ?? 'en', this.auth.profile()?.level);
  }

  async repeat(target: string) {
    this.error.set(null);
    this.speech.stopSpeaking();
    try {
      await this.speech.listen(this.round()?.language ?? 'en', heard => {
        const r = compareSpoken(target, heard);
        this.result.set(r);
        this.best[this.index()] = Math.max(this.best[this.index()] ?? 0, r.score);
      });
    } catch (e) { this.error.set((e as Error).message); }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    this.result.set(null);
    if (this.index() + 1 >= rd.lines.length) return this.finish();
    this.index.update(i => i + 1);
    this.play(rd.lines[this.index()].text);
  }

  private async finish() {
    const rd = this.round()!;
    const score = Math.round(rd.lines.reduce((n, _, i) => n + (this.best[i] ?? 0), 0) / rd.lines.length);
    try { this.end.set(await this.games.finish('shadowing', rd.id, score)); }
    catch (e) { this.error.set(apiError(e)); }
  }
}
