import { Component, ElementRef, OnDestroy, OnInit, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { AskResult, FinishResult, GamesService, WhoAmIRound, answerError } from '../core/games';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { CorrectionComponent, DiffTextComponent } from '../core/correction.component';
import { GameEndComponent } from './game-end.component';

interface Turn { result: AskResult }

/** Qui suis-je ? : deviner le mot secret en posant des questions oui/non (corrigées), 20 au maximum. */
@Component({
  selector: 'app-game-whoami',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, DiffTextComponent, GameEndComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="question" [size]="26" /> {{ i18n.t('games.whoami') }}</h1>
      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (end(); as r) {
        <app-game-end [result]="r" (replay)="start()">
          <p>{{ solved() ? i18n.t('games.foundIt') : i18n.t('games.itWas') }} <strong>{{ secret() }}</strong></p>
        </app-game-end>
      } @else if (round(); as rd) {
        <div class="gm-source gm-secret">
          <span class="gm-context"><app-icon name="question" [size]="14" /> {{ rd.category }}</span>
          <p>???</p>
          <span class="muted small">{{ i18n.t('games.whoamiHelp') }}</span>
        </div>
        <div class="gm-progress">
          <span class="eyebrow">{{ i18n.t('games.questionsLeft', { n: left() }) }}</span>
          <span class="gm-points">💡 {{ hints().length }}</span>
        </div>

        @if (hints().length) {
          <ul class="gm-hints">@for (h of hints(); track $index) { <li dir="auto">💡 {{ h }}</li> }</ul>
        }

        <div class="gm-log" #log>
          @for (t of turns(); track $index) {
            <div class="gm-turn">
              <div class="gm-q">
                <span class="gm-q-text" dir="auto">
                  @if (t.result.spoken) { <app-icon name="mic" [size]="13" /> }
                  <app-diff-text [text]="t.result.original" [other]="t.result.corrected" />
                </span>
                <span class="gm-a" [class]="'gm-a ' + t.result.answer">{{ i18n.t(answerKey(t.result)) }}</span>
              </div>
              <app-correction [original]="t.result.original" [corrections]="t.result.corrections" [corrected]="t.result.corrected"
                              [spoken]="t.result.spoken" [showOriginal]="false" />
            </div>
          }
        </div>

        <form class="gm-answer" (ngSubmit)="ask()">
          @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
          <textarea name="q" [(ngModel)]="text" rows="2" maxlength="300" [placeholder]="i18n.t('games.askPlaceholder')"
                    [disabled]="busy()" (keydown.enter)="$event.preventDefault(); ask()"></textarea>
          <div class="row-actions">
            <button type="button" class="secondary" (click)="hint()" [disabled]="busy() || hintsLeft() === 0">💡 {{ i18n.t('games.hint') }}</button>
            <button type="button" class="link" (click)="giveUp()" [disabled]="busy()">{{ i18n.t('games.giveUp') }}</button>
            @if (speech.canListen) {
              <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy()"
                      [attr.aria-label]="i18n.t('scene.speak')"><app-icon [name]="speech.listening() ? 'stop' : 'mic'" /></button>
            }
            <button type="submit" class="primary" [disabled]="busy() || !text.trim()">
              @if (busy()) { <span class="spinner" aria-hidden="true"></span> } {{ i18n.t('games.ask') }}
            </button>
          </div>
        </form>
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span><p class="muted">{{ i18n.t('games.preparing') }}</p></div>
      }
    </div>
  `,
})
export class GameWhoAmIPage implements OnInit, OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<WhoAmIRound | null>(null);
  turns = signal<Turn[]>([]);
  hints = signal<string[]>([]);
  hintsLeft = signal(3);
  left = signal(20);
  secret = signal<string | null>(null);
  solved = signal(false);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  answerError = signal<string | null>(null);
  text = '';
  /** Dictée utilisée pour la question en cours. */
  private spoken = false;
  private log = viewChild<ElementRef<HTMLElement>>('log');

  constructor() {
    effect(() => { this.turns(); const el = this.log()?.nativeElement; if (el) queueMicrotask(() => el.scrollTo({ top: el.scrollHeight })); });
  }

  ngOnInit() { this.start(); }
  ngOnDestroy() { this.speech.stopListening(); }

  async start() {
    this.round.set(null); this.turns.set([]); this.hints.set([]); this.hintsLeft.set(3); this.secret.set(null);
    this.solved.set(false); this.end.set(null); this.error.set(null); this.text = ''; this.spoken = false;
    try {
      const rd = await this.games.startWhoAmI();
      this.left.set(rd.maxQuestions);
      this.round.set(rd);
    } catch (e) { this.error.set(apiError(e)); }
  }

  answerKey(r: AskResult): TextKey {
    if (r.kind === 'guess') return r.solved ? 'games.guessRight' : 'games.guessWrong';
    return `games.answer.${r.answer}` as TextKey;
  }

  async ask() {
    const rd = this.round();
    const text = this.text.trim();
    if (!rd || !text || this.busy()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    try {
      const r = await this.games.ask(rd.id, text, this.spoken);
      this.turns.update(t => [...t, { result: r }]);
      this.spoken = false;
      this.left.set(r.questionsLeft);
      this.text = '';
      if (r.over) await this.finish(r);
    } catch (e) { this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage)); }
    finally { this.busy.set(false); }
  }

  async hint() {
    const rd = this.round();
    if (!rd) return;
    try {
      const h = await this.games.hint(rd.id);
      this.hints.update(x => [...x, h.hint]);
      this.hintsLeft.set(h.hintsLeft);
    } catch (e) { this.error.set(apiError(e)); }
  }

  async giveUp() {
    const rd = this.round();
    if (!rd) return;
    try { await this.finish(await this.games.giveUp(rd.id)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  async mic() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    try { await this.speech.listen(this.auth.profile()?.targetLanguage ?? 'en', heard => { this.text = heard; this.spoken = true; }); }
    catch (e) { this.error.set((e as Error).message); }
  }

  private async finish(r: AskResult) {
    this.secret.set(r.secret);
    this.solved.set(r.solved);
    this.end.set(await this.games.finish('whoami', this.round()!.id, 0));
  }
}
