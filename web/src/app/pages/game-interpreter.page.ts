import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { FinishResult, GamesService, InterpreterResult, InterpreterRound, answerError } from '../core/games';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { GameEndComponent } from './game-end.component';
import { CorrectionComponent } from '../core/correction.component';

/** L'Interprète : traduire 6 à 8 phrases de la vie réelle, à l'écrit ou à la voix ; le sens et la langue sont jugés. */
@Component({
  selector: 'app-game-interpreter',
  imports: [FormsModule, RouterLink, IconComponent, GameEndComponent, CorrectionComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="headset" [size]="26" /> {{ i18n.t('games.interpreter') }}</h1>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (end(); as r) {
        <app-game-end [result]="r" (replay)="start()">
          @if (missed() > 0) { <p class="small">{{ i18n.t('games.missedSaved', { n: missed() }) }}</p> }
        </app-game-end>
      } @else if (round(); as rd) {
        @let item = rd.items[index()];
        <div class="gm-progress">
          <span class="eyebrow">{{ i18n.t('games.phrase', { pos: index() + 1, total: rd.items.length }) }}</span>
          <span class="gm-points">{{ total() }} pts</span>
        </div>
        <div class="progress"><span [style.width.%]="index() / rd.items.length * 100"></span></div>

        <div class="gm-source">
          <span class="gm-context"><app-icon name="user" [size]="14" /> {{ item.context }}</span>
          <p dir="auto">« {{ item.source }} »</p>
          <span class="muted small">{{ i18n.t('games.translateInto', { lang: targetName() }) }}</span>
        </div>

        @if (!result()) {
          <form class="gm-answer" (ngSubmit)="submit()">
            @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
            <textarea name="t" [(ngModel)]="text" rows="2" maxlength="500" [placeholder]="i18n.t('games.yourTranslation')"
                      [disabled]="busy()" (keydown.enter)="$event.preventDefault(); submit()"></textarea>
            <div class="row-actions">
              @if (speech.canListen) {
                <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy()"
                        [attr.aria-label]="speech.listening() ? i18n.t('scene.stopDictation') : i18n.t('scene.speak')">
                  <app-icon [name]="speech.listening() ? 'stop' : 'mic'" />
                </button>
              }
              <button type="submit" class="primary" [disabled]="busy() || !text.trim()">
                @if (busy()) { <span class="spinner" aria-hidden="true"></span> } {{ i18n.t('games.check') }}
              </button>
            </div>
          </form>
        } @else {
          @let r = result()!;
          <div class="gm-verdict" [class]="'gm-verdict ' + r.meaning">
            <span class="gm-verdict-icon">{{ r.meaning === 'correct' ? '✓' : r.meaning === 'partial' ? '≈' : '✗' }}</span>
            <div>
              <strong>{{ i18n.t(verdictKey(r.meaning)) }}</strong>
              @if (r.meaningNote) { <p dir="auto">{{ r.meaningNote }}</p> }
            </div>
            <span class="gm-gain">+{{ r.points }}</span>
          </div>
          <!-- Sens faux : la phrase n'est pas corrigée, seule la bonne traduction est montrée. -->
          <app-correction [original]="r.original" [corrections]="r.corrections" [natural]="r.natural" [corrected]="r.corrected"
                          [spoken]="r.spoken" [showPerfect]="r.meaning !== 'wrong'" />
          @if (!r.natural) {
            <div class="sc-natural">
              <span class="sc-natural-tag"><app-icon name="sparkles" [size]="14" /> {{ i18n.t('games.reference') }}</span>
              <p dir="auto">{{ r.reference }}</p>
              @if (speech.canSpeak) {
                <div class="sc-natural-actions"><button type="button" (click)="say(r.reference)"><app-icon name="volume" [size]="15" /> {{ i18n.t('natural.listen') }}</button></div>
              }
            </div>
          }
          <div class="ex-actions">
            <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.items.length ? i18n.t('games.next') : i18n.t('games.seeScore') }}</button>
          </div>
        }
      } @else if (!error()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span><p class="muted">{{ i18n.t('games.preparing') }}</p></div>
      }
    </div>
  `,
})
export class GameInterpreterPage implements OnInit, OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<InterpreterRound | null>(null);
  index = signal(0);
  result = signal<InterpreterResult | null>(null);
  results = signal<InterpreterResult[]>([]);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  answerError = signal<string | null>(null);
  text = '';
  private spoken = false;

  total = computed(() => this.results().reduce((s, r) => s + r.points, 0));
  missed = computed(() => this.results().filter(r => r.meaning !== 'correct' || r.corrections.some(c => c.kind !== 'suggestion')).length);
  targetName = computed(() => this.i18n.t(`language.${this.auth.profile()?.targetLanguage ?? 'en'}` as TextKey));

  ngOnInit() { this.start(); }
  ngOnDestroy() { this.speech.stopListening(); this.speech.stopSpeaking(); }

  async start() {
    this.round.set(null); this.end.set(null); this.result.set(null); this.results.set([]); this.index.set(0);
    this.error.set(null); this.text = '';
    try { this.round.set(await this.games.startInterpreter()); }
    catch (e) { this.error.set(apiError(e)); }
  }

  verdictKey = (m: string) => (m === 'correct' ? 'games.correct' : m === 'partial' ? 'games.partial' : 'games.wrong') as TextKey;

  async mic() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    try {
      await this.speech.listen(this.auth.profile()?.targetLanguage ?? 'en', heard => { this.text = heard; this.spoken = true; });
    } catch (e) { this.error.set((e as Error).message); }
  }

  async submit() {
    const rd = this.round();
    if (!rd || !this.text.trim() || this.busy()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    try {
      const r = await this.games.answer(rd.id, this.index(), this.text.trim(), this.spoken);
      this.result.set(r);
      this.results.update(rs => [...rs, r]);
    } catch (e) { this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage)); }
    finally { this.busy.set(false); }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    if (this.index() + 1 < rd.items.length) {
      this.index.update(i => i + 1);
      this.result.set(null);
      this.answerError.set(null);
      this.text = '';
      this.spoken = false;
      return;
    }
    try { this.end.set(await this.games.finish('interpreter', rd.id, 0)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  say(text: string) { this.speech.speak(text, this.auth.profile()?.targetLanguage ?? 'en', this.auth.profile()?.level); }
}
