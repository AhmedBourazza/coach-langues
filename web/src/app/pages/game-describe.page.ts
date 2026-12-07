import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { DescribeResult, DescribeRound, FinishResult, GamesService, answerError, forbiddenUsed } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { CorrectionComponent } from '../core/correction.component';
import { GameEndComponent } from './game-end.component';
import { GameIntroComponent } from './game-intro.component';
import { TranscribingComponent } from '../core/wait-icons.component';

const TRIES = 6;

/**
 * Fais-moi deviner : un duel face à un robot devineur. Le joueur tient une carte (le mot, ses mots interdits) et la
 * décrit ; le robot réfléchit puis propose sa réponse dans une bulle. 6 ampoules = 6 essais par carte. Les mots
 * interdits sont repérés pendant la frappe, avant l'envoi. 5 cartes par partie, visibles en haut comme un paquet.
 */
@Component({
  selector: 'app-game-describe',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, GameEndComponent, GameIntroComponent, TranscribingComponent],
  styles: [`
    :host { display: block; max-width: 900px; margin: 0 auto; }
    .dg-deck { display: inline-flex; gap: 5px; }
    .dg-deck i { width: 18px; height: 24px; border-radius: 4px; border: 1.5px solid var(--g1); display: grid; place-items: center; font-style: normal; font-size: .7rem; font-weight: 800; }
    .dg-deck i.on { background: var(--g2); transform: translateY(-3px); } .dg-deck i.won { background: var(--sage); border-color: var(--sage); color: var(--on-accent); }
    .dg-deck i.lost { background: var(--danger); border-color: var(--danger); color: var(--on-accent); }
    .dg-stage { display: grid; grid-template-columns: 1.1fr 1fr; gap: 26px; align-items: center; margin: 8px 0 18px; }
    .dg-card { position: relative; padding: 26px 22px 22px; border-radius: 22px; text-align: center; background: var(--paper-2); border: 2px solid var(--ink);
      box-shadow: 6px 6px 0 var(--g2); transform: rotate(-2deg); animation: dg-deal .5s cubic-bezier(.2, 1.3, .4, 1) both; }
    @keyframes dg-deal { from { opacity: 0; transform: translateY(30px) rotate(-14deg); } }
    .dg-card::before { content: ''; position: absolute; inset: 8px; border: 1.5px dashed color-mix(in srgb, var(--g1) 45%, transparent); border-radius: 15px; pointer-events: none; }
    .dg-word { margin: 6px 0 2px; font-family: var(--display); font-size: clamp(2.1rem, 6vw, 3rem); line-height: 1.05; color: var(--g1); overflow-wrap: anywhere; }
    .dg-ban { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; }
    .dg-ban span { padding: 3px 10px; border-radius: 6px; background: color-mix(in srgb, var(--danger) 13%, var(--paper)); color: var(--danger-ink); font-weight: 700; font-size: .9rem;
      text-decoration: line-through; text-decoration-thickness: 2px; transition: transform .2s; }
    .dg-ban span.hit { background: var(--danger); color: var(--on-accent); transform: scale(1.12); animation: dg-buzz .3s 2; }
    @keyframes dg-buzz { 50% { transform: scale(1.12) rotate(4deg); } }
    .dg-bot { display: grid; justify-items: center; gap: 12px; }
    .dg-bubble { position: relative; min-height: 58px; max-width: 100%; padding: 12px 18px; border-radius: 20px; background: var(--ink); color: var(--on-ink);
      font-family: var(--display); font-size: 1.2rem; text-align: center; overflow-wrap: anywhere; }
    .dg-bubble::after { content: ''; position: absolute; bottom: -10px; left: 50%; margin-left: -10px; border: 10px solid transparent; border-bottom: 0; border-top-color: var(--ink); }
    .dg-bubble.pop { animation: dg-pop .35s cubic-bezier(.2, 1.6, .4, 1); }
    @keyframes dg-pop { from { transform: scale(.4); opacity: 0; } }
    .dg-dots i { display: inline-block; width: 8px; height: 8px; margin: 0 3px; border-radius: 50%; background: currentColor; animation: dg-dot 1s infinite; }
    .dg-dots i:nth-child(2) { animation-delay: .15s; } .dg-dots i:nth-child(3) { animation-delay: .3s; }
    @keyframes dg-dot { 50% { transform: translateY(-6px); opacity: .4; } }
    .dg-head { position: relative; width: 120px; height: 96px; border-radius: 30px; background: linear-gradient(160deg, var(--g2), var(--gd)); border: 2px solid var(--ink);
      box-shadow: 4px 4px 0 var(--ink); display: grid; place-items: center; transition: transform .3s; margin-top: 30px; }
    .dg-head::before { content: ''; position: absolute; top: -22px; left: 57px; width: 3px; height: 20px; background: var(--ink); }
    .dg-head::after { content: ''; position: absolute; top: -30px; left: 52px; width: 13px; height: 13px; border-radius: 50%; background: var(--vermilion); border: 2px solid var(--ink); }
    .dg-face { width: 84px; height: 52px; border-radius: 16px; background: #10202a; display: grid; grid-template-columns: 1fr 1fr; place-items: center; padding: 6px 10px 14px; position: relative; }
    .dg-face i { width: 14px; height: 14px; border-radius: 50%; background: #7ef0ff; box-shadow: 0 0 8px #7ef0ff; transition: all .3s; animation: dg-blink 4s infinite; }
    .dg-face b { position: absolute; bottom: 8px; left: 30px; width: 24px; height: 4px; border-radius: 4px; background: #7ef0ff; transition: all .3s; }
    @keyframes dg-blink { 0%, 94%, 100% { transform: scaleY(1); } 97% { transform: scaleY(.1); } }
    .dg-bot.thinking .dg-face i { transform: translate(4px, -4px); }
    .dg-bot.thinking .dg-head::after { animation: dg-ping .6s infinite alternate; }
    @keyframes dg-ping { to { background: var(--mustard); box-shadow: 0 0 12px var(--mustard); } }
    .dg-bot.happy .dg-head { animation: dg-jump .5s ease 2; } .dg-bot.happy .dg-face i { height: 7px; border-radius: 7px 7px 0 0; }
    .dg-bot.happy .dg-face b { height: 10px; border-radius: 0 0 12px 12px; }
    .dg-bot.sad .dg-head { animation: dg-no .45s ease; } .dg-bot.sad .dg-face b { border-radius: 12px 12px 0 0; height: 6px; bottom: 6px; }
    @keyframes dg-jump { 50% { transform: translateY(-14px); } } @keyframes dg-no { 25% { transform: rotate(-8deg); } 75% { transform: rotate(8deg); } }
    .dg-tries { display: grid; justify-items: center; gap: 4px; }
    .dg-bulbs { display: flex; gap: 3px; font-size: 1.1rem; } .dg-bulbs span { transition: filter .3s, opacity .3s; } .dg-bulbs span.off { filter: grayscale(1); opacity: .3; }
    .dg-tries-n { font-family: var(--mono); font-size: .78rem; font-weight: 700; letter-spacing: .03em; color: var(--ink-soft); }
    .dg-tries.low .dg-tries-n { color: var(--danger-ink); }
    .dg-form { display: grid; gap: 8px; padding: 14px; border-radius: 18px; background: var(--paper-2); border: 1.5px solid var(--rule); }
    .dg-form textarea { resize: vertical; }
    .dg-warn { margin: 0; color: var(--danger-ink); font-weight: 700; font-size: .92rem; }
    .dg-row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
    .dg-tries { display: grid; gap: 10px; margin-top: 14px; }
    .dg-try { display: grid; grid-template-columns: 34px 1fr; gap: 10px; align-items: start; }
    .dg-n { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; background: var(--paper-3); }
    .dg-try.won .dg-n { background: var(--sage); color: var(--on-sage); } .dg-try.lost .dg-n { background: var(--danger); color: var(--on-accent); }
    .dg-guess { margin: 6px 0 0; font-weight: 700; }
    .dg-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-radius: 16px; margin-top: 14px;
      color: var(--on-accent); background: var(--danger); animation: dg-pop .4s ease; } .dg-banner.won { background: var(--sage); color: var(--on-sage); }
    .dg-banner strong { font-family: var(--display); font-size: 1.2rem; }
    .dg-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; width: 100%; }
    .dg-mini { padding: 14px 10px; border-radius: 14px; border: 2px solid var(--danger); background: var(--paper-2); text-align: center; animation: dg-deal .4s ease both; }
    .dg-mini.won { border-color: var(--sage); } .dg-mini strong { display: block; font-family: var(--display); font-size: 1.15rem; overflow-wrap: anywhere; }
    @media (max-width: 680px) {
      .dg-stage { grid-template-columns: minmax(0, 1fr); gap: 18px; } .dg-bot { grid-template-columns: auto 1fr; align-items: center; justify-items: start; }
      .dg-head { width: 86px; height: 70px; border-radius: 22px; } .dg-face { width: 62px; height: 40px; }
      .dg-head::before { left: 41px; } .dg-head::after { left: 36px; } .dg-face b { left: 20px; }
      .dg-bubble { font-size: 1.05rem; } .dg-bubble::after { display: none; } .dg-tries { grid-column: 1 / -1; }
    }
    @media (prefers-reduced-motion: reduce) { .dg-card, .dg-mini, .dg-bubble.pop, .dg-head, .dg-face i, .dg-dots i, .dg-banner { animation: none !important; } }
  `],
  template: `
    @if (!round()) {
      <app-game-intro game="describe" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-describe gm-finish">
        <h1 class="gm-finish-title">{{ i18n.t('dg.found', { n: wins(), total: round()!.words.length }) }}</h1>
        <app-game-end [result]="r" (replay)="start()">
          <div class="dg-gallery">
            @for (w of round()!.words; track $index; let i = $index) {
              <div class="dg-mini" [class.won]="results()[i]?.found" [style.animation-delay.ms]="i * 80">
                <strong dir="auto">{{ w.word }}</strong>
                <span class="small muted">{{ results()[i]?.found ? i18n.t('dg.inTries', { n: results()[i]!.tries }) : '✗' }}</span>
              </div>
            }
          </div>
        </app-game-end>
      </div>
    } @else {
      @let rd = round()!;
      @let w = rd.words[index()];
      <header class="gbar g-describe">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="chat" [size]="18" /> {{ i18n.t('game.describe.title') }}</span>
        <span class="dg-deck gbar-stat" role="img" [attr.aria-label]="i18n.t('games.wordPos', { pos: index() + 1, total: rd.words.length })">
          @for (x of rd.words; track $index; let i = $index) {
            <i [class.on]="i === index()" [class.won]="results()[i]?.found" [class.lost]="results()[i] && !results()[i]!.found">{{ results()[i] ? (results()[i]!.found ? '✓' : '✗') : '' }}</i>
          }
        </span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="g-describe">
        <div class="dg-stage">
          @for (c of [w]; track index()) {
            <div class="dg-card">
              <span class="eyebrow">{{ i18n.t('games.makeGuess') }}</span>
              <p class="dg-word" dir="auto">{{ c.word }}</p>
              <span class="muted small" dir="auto">{{ c.translation }}</span>
              <div class="dg-ban" [attr.aria-label]="i18n.t('games.forbidden')">
                @for (f of c.forbidden; track f) { <span [class.hit]="typedBanned() === f" dir="auto">{{ f }}</span> }
              </div>
            </div>
          }
          <div class="dg-bot" [class.thinking]="busy()" [class.happy]="mood() === 'happy'" [class.sad]="mood() === 'sad'">
            @if (busy()) {
              <div class="dg-bubble"><span class="dg-dots" [attr.aria-label]="i18n.t('dg.thinking')"><i></i><i></i><i></i></span></div>
            } @else if (lastTry(); as t) {
              @if (!t.rejected) { <div class="dg-bubble pop" dir="auto" aria-live="polite">{{ i18n.t('games.aiGuess', { guess: t.guess ?? '' }) }}</div> }
              @else { <div class="dg-bubble pop">🙉 {{ i18n.t('dg.cantHear') }}</div> }
            } @else {
              <div class="dg-bubble">{{ i18n.t('dg.ready') }}</div>
            }
            <div class="dg-head" aria-hidden="true"><div class="dg-face"><i></i><i></i><b></b></div></div>
            <div class="dg-tries" [class.low]="triesLeft() <= 2">
              <div class="dg-bulbs" aria-hidden="true">
                @for (b of bulbs; track b) { <span [class.off]="b >= triesLeft()">💡</span> }
              </div>
              <span class="dg-tries-n" aria-live="polite">{{ i18n.t('dg.robotTries', { n: triesLeft(), total: bulbs.length }) }}</span>
            </div>
          </div>
        </div>

        @if (!wordDone()) {
          <form class="dg-form" (ngSubmit)="send()">
            @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
            <textarea name="d" [ngModel]="text()" (ngModelChange)="text.set($event)" rows="2" maxlength="400" [placeholder]="i18n.t('games.describePlaceholder')"
                      [disabled]="busy() || speech.transcribing()" (keydown.enter)="$event.preventDefault(); send()" [attr.aria-invalid]="!!typedBanned()"></textarea>
            @if (typedBanned(); as b) { <p class="dg-warn" role="alert">🚫 {{ i18n.t('dg.banned', { word: b }) }}</p> }
            <div class="dg-row">
              @if (speech.canListen) {
                <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy() || speech.transcribing()"
                        [attr.aria-label]="micLabel()">
                  @if (speech.transcribing()) { <app-transcribing /> } @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" /> }
                </button>
              }
              <button type="submit" class="primary" [disabled]="busy() || !text().trim() || !!typedBanned()">
                {{ i18n.t('dg.send') }}
              </button>
            </div>
          </form>
        } @else {
          <div class="dg-banner" [class.won]="found()">
            <strong>{{ found() ? i18n.t('games.aiFound') : i18n.t('games.aiMissed', { word: w.word }) }}</strong>
            <button type="button" class="secondary" (click)="next()">{{ index() + 1 < rd.words.length ? i18n.t('dg.nextCard') : i18n.t('games.seeScore') }}</button>
          </div>
        }

        @if (tries().length) {
          <div class="dg-tries">
            @for (t of tries(); track $index; let n = $index) {
              <div class="dg-try" [class.won]="t.found" [class.lost]="!t.found && !t.rejected">
                <span class="dg-n">{{ t.rejected ? '🚫' : n + 1 }}</span>
                <div>
                  <app-correction [original]="t.original" [corrections]="t.corrections" [corrected]="t.corrected" [spoken]="t.spoken" [showPerfect]="!t.rejected" />
                  @if (t.rejected) { <p class="dg-guess error small">{{ i18n.t('games.usedForbidden', { word: t.forbiddenWord ?? '' }) }}</p> }
                  @else { <p class="dg-guess">🤖 {{ i18n.t('games.aiGuess', { guess: t.guess ?? '' }) }} {{ t.found ? '✓' : '✗' }}</p> }
                </div>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class GameDescribePage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<DescribeRound | null>(null);
  loading = signal(false);
  index = signal(0);
  tries = signal<DescribeResult[]>([]);
  /** Résultat de chaque carte jouée : trouvée, en combien d'essais. */
  results = signal<({ found: boolean; tries: number } | undefined)[]>([]);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  answerError = signal<string | null>(null);
  text = signal('');
  /** Dictée utilisée pour la description en cours. */
  private spoken = false;

  lastTry = computed(() => this.tries().at(-1) ?? null);
  found = computed(() => this.tries().some(t => t.found));
  bulbs = Array.from({ length: TRIES }, (_, i) => i);
  triesLeft = computed(() => TRIES - this.tries().filter(t => !t.rejected).length);
  wordDone = computed(() => this.found() || this.triesLeft() <= 0);
  mood = computed(() => (this.busy() ? null : this.found() ? 'happy' : this.lastTry() && !this.lastTry()!.rejected ? 'sad' : null));
  wins = computed(() => this.results().filter(r => r?.found).length);
  /** Mot interdit (ou le mot lui-même) repéré pendant la frappe. */
  typedBanned = computed(() => {
    const w = this.round()?.words[this.index()];
    return w ? forbiddenUsed(this.text(), [w.word, ...w.forbidden]) : null;
  });

  ngOnDestroy() { this.speech.stopListening(); }

  async start() {
    this.loading.set(true);
    this.round.set(null); this.end.set(null); this.error.set(null); this.answerError.set(null);
    this.index.set(0); this.tries.set([]); this.results.set([]); this.text.set(''); this.spoken = false;
    try { this.round.set(await this.games.startDescribe()); }
    catch (e) { this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  async send() {
    const rd = this.round();
    const text = this.text().trim();
    if (!rd || !text || this.busy() || this.typedBanned()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    try {
      const r = await this.games.attempt(rd.id, this.index(), text, this.spoken);
      this.tries.update(t => [...t, r]);
      if (!r.rejected) { this.text.set(''); this.spoken = false; }
      if (this.wordDone()) {
        const used = this.tries().filter(t => !t.rejected).length;
        this.results.update(rs => { const n = [...rs]; n[this.index()] = { found: this.found(), tries: used }; return n; });
      }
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
      this.text.set('');
      this.spoken = false;
      return;
    }
    try { this.end.set(await this.games.finish('describe', rd.id, 0)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  /** Le bouton du micro dit ce qu'il fait : dicter, arrêter, ou attendre le texte. */
  micLabel() {
    return this.i18n.t(this.speech.transcribing() ? 'dictation.transcribing' : this.speech.listening() ? 'scene.stopDictation' : 'scene.speak');
  }

  async mic() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    try { await this.speech.listen(this.auth.profile()?.targetLanguage ?? 'en', heard => { this.text.set(heard); this.spoken = true; }); }
    catch (e) { this.error.set((e as Error).message); }
  }
}
