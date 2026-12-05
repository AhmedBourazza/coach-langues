import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { DescribeResult, DescribeRound, FinishResult, GamesService, answerError } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { CorrectionComponent } from '../core/correction.component';
import { GameEndComponent } from './game-end.component';

interface Try { result: DescribeResult }

/** Fais-moi deviner : décrire un mot sans le dire ni dire les mots interdits ; l'IA doit le trouver (3 essais). */
@Component({
  selector: 'app-game-describe',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, GameEndComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="chat" [size]="26" /> {{ i18n.t('games.describe') }}</h1>
      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (end(); as r) {
        <app-game-end [result]="r" (replay)="start()" />
      } @else if (round(); as rd) {
        @let w = rd.words[index()];
        <div class="gm-progress">
          <span class="eyebrow">{{ i18n.t('games.wordPos', { pos: index() + 1, total: rd.words.length }) }}</span>
          <span class="gm-points">{{ i18n.t('games.triesLeft', { n: triesLeft() }) }}</span>
        </div>
        <div class="progress"><span [style.width.%]="index() / rd.words.length * 100"></span></div>

        <div class="gm-card-word">
          <span class="eyebrow">{{ i18n.t('games.makeGuess') }}</span>
          <p class="gm-term-big">{{ w.word }}</p>
          <span class="muted small" dir="auto">({{ w.translation }})</span>
          <div class="gm-forbidden">
            <span class="muted small">{{ i18n.t('games.forbidden') }}</span>
            @for (f of w.forbidden; track f) { <span class="gm-ban">🚫 {{ f }}</span> }
          </div>
        </div>

        @for (t of tries(); track $index) {
          <div class="gm-try">
            <!-- Mot interdit : la description n'est pas jugée, elle reste affichée telle quelle. -->
            <app-correction [original]="t.result.original" [corrections]="t.result.corrections" [corrected]="t.result.corrected"
                            [spoken]="t.result.spoken" [showPerfect]="!t.result.rejected" />
            @if (t.result.rejected) {
              <p class="error small">{{ i18n.t('games.usedForbidden', { word: t.result.forbiddenWord ?? '' }) }}</p>
            } @else {
              <p class="gm-ai-guess" [class.good]="t.result.found">🤖 {{ i18n.t('games.aiGuess', { guess: t.result.guess ?? '' }) }}
                {{ t.result.found ? '✓' : '✗' }}</p>
            }
          </div>
        }

        @if (!wordDone()) {
          <form class="gm-answer" (ngSubmit)="send()">
            @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
            <textarea name="d" [(ngModel)]="text" rows="2" maxlength="400" [placeholder]="i18n.t('games.describePlaceholder')"
                      [disabled]="busy()" (keydown.enter)="$event.preventDefault(); send()"></textarea>
            <div class="row-actions">
              @if (speech.canListen) {
                <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy()"
                        [attr.aria-label]="i18n.t('scene.speak')"><app-icon [name]="speech.listening() ? 'stop' : 'mic'" /></button>
              }
              <button type="submit" class="primary" [disabled]="busy() || !text.trim()">
                @if (busy()) { <span class="spinner" aria-hidden="true"></span> } {{ i18n.t('games.send') }}
              </button>
            </div>
          </form>
        } @else {
          <div class="gm-verdict" [class]="'gm-verdict ' + (found() ? 'correct' : 'wrong')">
            <span class="gm-verdict-icon">{{ found() ? '✓' : '✗' }}</span>
            <div><strong>{{ found() ? i18n.t('games.aiFound') : i18n.t('games.aiMissed', { word: w.word }) }}</strong></div>
          </div>
          <div class="ex-actions">
            <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.words.length ? i18n.t('games.next') : i18n.t('games.seeScore') }}</button>
          </div>
        }
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span><p class="muted">{{ i18n.t('games.preparing') }}</p></div>
      }
    </div>
  `,
})
export class GameDescribePage implements OnInit, OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<DescribeRound | null>(null);
  index = signal(0);
  tries = signal<Try[]>([]);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  answerError = signal<string | null>(null);
  text = '';
  /** Dictée utilisée pour la description en cours. */
  private spoken = false;

  found = computed(() => this.tries().some(t => t.result.found));
  triesLeft = computed(() => 3 - this.tries().filter(t => !t.result.rejected).length);
  wordDone = computed(() => this.found() || this.triesLeft() <= 0);

  ngOnInit() { this.start(); }
  ngOnDestroy() { this.speech.stopListening(); }

  async start() {
    this.round.set(null); this.end.set(null); this.error.set(null); this.index.set(0); this.tries.set([]); this.text = ''; this.spoken = false;
    try { this.round.set(await this.games.startDescribe()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  async send() {
    const rd = this.round();
    const text = this.text.trim();
    if (!rd || !text || this.busy()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    try {
      const r = await this.games.attempt(rd.id, this.index(), text, this.spoken);
      this.tries.update(t => [...t, { result: r }]);
      if (!r.rejected) { this.text = ''; this.spoken = false; }
    } catch (e) { this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage)); }
    finally { this.busy.set(false); }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    if (this.index() + 1 < rd.words.length) {
      this.index.update(i => i + 1);
      this.tries.set([]);
      this.answerError.set(null);
      this.text = '';
      this.spoken = false;
      return;
    }
    try { this.end.set(await this.games.finish('describe', rd.id, 0)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  async mic() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    try { await this.speech.listen(this.auth.profile()?.targetLanguage ?? 'en', heard => { this.text = heard; this.spoken = true; }); }
    catch (e) { this.error.set((e as Error).message); }
  }
}
