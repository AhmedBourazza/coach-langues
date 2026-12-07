import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { FinishResult, GamesService, VoicemailAnswer, VoicemailRound, highlight } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { GameEndComponent } from './game-end.component';
import { GameIntroComponent } from './game-intro.component';
import { VoicePrepComponent } from '../core/wait-icons.component';

/** Écoutes possibles avant d'avoir répondu à toutes les questions d'un message (ensuite : illimitées). */
const PLAYS = 3;

interface Answered { choice: number; result: VoicemailAnswer }

/**
 * Messagerie (compréhension orale) : 3 messages vocaux dans la langue apprise. On les écoute (3 fois au plus, au
 * ralenti si besoin), on répond aux questions ; le serveur note. Une fois un message traité, sa transcription
 * s'affiche avec les passages qui donnaient les réponses, et l'expression à retenir.
 */
@Component({
  selector: 'app-game-voicemail',
  imports: [RouterLink, IconComponent, GameEndComponent, GameIntroComponent, VoicePrepComponent],
  styles: [`
    :host { display: block; max-width: 980px; margin: 0 auto; }
    .vm { display: grid; grid-template-columns: 290px 1fr; gap: 20px; align-items: start; }
    .vm-inbox { border-radius: 26px; padding: 16px 12px; background: linear-gradient(160deg, var(--gd), color-mix(in srgb, var(--gd) 70%, #000));
      color: var(--on-accent); box-shadow: var(--shadow-lg); display: grid; gap: 8px; position: sticky; top: 90px; }
    .vm-inbox h2 { margin: 2px 8px 6px; font-size: 1rem; font-family: var(--mono); letter-spacing: .08em; text-transform: uppercase; display: flex; justify-content: space-between; }
    .vm-msg { display: grid; grid-template-columns: 42px 1fr auto; gap: 10px; align-items: center; text-align: start; padding: 10px; border-radius: 16px;
      border: 0; background: rgba(255,255,255,.08); color: inherit; font: inherit; cursor: pointer; transition: background .2s, transform .2s; }
    .vm-msg:hover { background: rgba(255,255,255,.16); }
    .vm-msg.on { background: #fff; color: #0b2530; transform: scale(1.02); }
    .vm-avatar { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 1.1rem; background: var(--g2); color: #062a33; }
    .vm-who { display: grid; min-width: 0; strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } small { opacity: .75; font-family: var(--mono); font-size: .72rem; } }
    .vm-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--vermilion); box-shadow: 0 0 0 3px rgba(255,90,54,.25); }
    .vm-tally { font-family: var(--mono); font-weight: 700; font-size: .85rem; }
    .vm-player { display: grid; gap: 16px; }
    .vm-call { display: grid; grid-template-columns: auto 1fr; gap: 18px; align-items: center; padding: 20px; border-radius: 22px; border: 1.5px solid var(--ink);
      background: var(--paper-2); box-shadow: 5px 5px 0 var(--g2); }
    .vm-play { width: 84px; height: 84px; border-radius: 50%; border: 0; display: grid; place-items: center; cursor: pointer; color: var(--on-accent);
      background: radial-gradient(circle at 30% 30%, var(--g2), var(--gd)); box-shadow: 0 8px 22px color-mix(in srgb, var(--g1) 45%, transparent); transition: transform .15s; }
    .vm-play:hover:not(:disabled) { transform: scale(1.06); }
    .vm-play:disabled { opacity: .45; cursor: not-allowed; }
    .vm-play.live { animation: vm-pulse 1.4s ease-in-out infinite; }
    @keyframes vm-pulse { 50% { box-shadow: 0 0 0 14px color-mix(in srgb, var(--g2) 22%, transparent); } }
    .vm-call h3 { margin: 0; font-family: var(--display); font-size: 1.35rem; }
    .vm-wave { display: flex; align-items: center; gap: 3px; height: 38px; margin: 8px 0; }
    .vm-wave i { flex: 1; max-width: 6px; border-radius: 3px; background: color-mix(in srgb, var(--g1) 40%, var(--rule)); transition: background .3s; }
    .vm-wave.live i { background: var(--g1); animation: vm-bar .9s ease-in-out infinite alternate; }
    @keyframes vm-bar { from { transform: scaleY(.35); } to { transform: scaleY(1); } }
    .vm-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: .88rem; }
    .vm-plays { display: inline-flex; gap: 4px; align-items: center; i { width: 10px; height: 10px; border-radius: 50%; background: var(--g1); } i.used { background: var(--rule); } }
    .vm-slow { display: inline-flex; align-items: center; gap: 6px; border: 1.5px solid var(--rule); background: transparent; color: inherit; border-radius: var(--radius-pill);
      padding: 4px 12px; font: inherit; font-weight: 700; cursor: pointer; &[aria-pressed='true'] { border-color: var(--g1); background: color-mix(in srgb, var(--g2) 22%, transparent); } }
    .vm-qs { display: grid; gap: 12px; position: relative; }
    .vm-qs.locked .vm-q { filter: blur(3px); opacity: .5; pointer-events: none; }
    .vm-lock { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; font-weight: 700; z-index: 1; padding: 20px; }
    .vm-lock span { padding: 10px 18px; border-radius: var(--radius-pill); background: var(--ink); color: var(--on-ink); }
    .vm-q { padding: 16px 18px; border-radius: 18px; background: var(--paper-2); border: 1.5px solid var(--rule); animation: vm-in .35s ease both; }
    .vm-q:nth-child(2) { animation-delay: .06s; } .vm-q:nth-child(3) { animation-delay: .12s; }
    @keyframes vm-in { from { opacity: 0; transform: translateY(8px); } }
    .vm-q p { margin: 0 0 10px; font-weight: 700; }
    .vm-opts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .vm-opt { padding: 12px 10px; border-radius: 14px; border: 1.5px solid var(--rule); background: var(--paper); color: inherit; font: inherit; cursor: pointer;
      transition: border-color .15s, transform .15s, background .2s; &:hover:not(:disabled) { border-color: var(--g1); transform: translateY(-2px); } }
    .vm-opt:disabled { cursor: default; opacity: 1; color: inherit; } .vm-opt:disabled:not(.right, .wrong) { opacity: .5; }
    .vm-opt.right { border-color: var(--sage); background: color-mix(in srgb, var(--sage) 18%, var(--paper)); font-weight: 700; }
    .vm-opt.wrong { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, var(--paper)); text-decoration: line-through; animation: vm-shake .35s; }
    @keyframes vm-shake { 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
    .vm-proof { margin: 10px 0 0; font-size: .88rem; color: var(--ink-soft); }
    .vm-script { padding: 18px 20px; border-radius: 18px; border: 1.5px dashed var(--g1); background: color-mix(in srgb, var(--g2) 8%, var(--paper-2)); }
    .vm-script p { margin: 6px 0 0; font-family: var(--display); font-size: 1.12rem; line-height: 1.6; }
    .vm-script mark { background: color-mix(in srgb, var(--g2) 45%, transparent); color: inherit; border-radius: 4px; padding: 0 2px; }
    .vm-key { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 14px 16px; border-radius: 16px; background: var(--ink); color: var(--on-ink); }
    .vm-key strong { font-family: var(--display); font-size: 1.15rem; } .vm-key small { display: block; opacity: .8; }
    .vm-key button { border: 0; background: var(--g2); color: #062a33; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; flex: none; }
    .vm-next { justify-self: end; }
    .vm-sum { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; width: 100%; max-width: 460px; text-align: start; }
    .vm-sum li { display: flex; justify-content: space-between; gap: 10px; padding: 10px 14px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); }
    @media (max-width: 760px) {
      .vm { grid-template-columns: minmax(0, 1fr); }
      .vm-inbox { position: static; grid-template-columns: repeat(3, 1fr); padding: 10px; border-radius: 20px; }
      .vm-inbox h2 { grid-column: 1 / -1; }
      .vm-msg { grid-template-columns: minmax(0, 1fr); justify-items: center; text-align: center; padding: 8px 4px; gap: 4px; }
      .vm-who small, .vm-dot { display: none; }
      .vm-who strong { font-size: .8rem; max-width: 90px; }
      .vm-call { grid-template-columns: minmax(0, 1fr); justify-items: center; text-align: center; }
      .vm-tools { justify-content: center; }
      .vm-opts { grid-template-columns: minmax(0, 1fr); }
    }
    @media (prefers-reduced-motion: reduce) { .vm-wave.live i, .vm-play.live, .vm-q, .vm-opt.wrong { animation: none; } }
  `],
  template: `
    @if (!round() && !end()) {
      <app-game-intro game="voicemail" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-voicemail gm-finish">
        <h1 class="gm-finish-title"><app-icon name="phone" [size]="28" /> {{ i18n.t('vm.inboxDone') }}</h1>
        <app-game-end [result]="r" (replay)="replay()">
          <ul class="vm-sum">
            @for (m of round()!.messages; track $index; let i = $index) {
              <li><span>{{ m.caller }}</span><strong>{{ correctIn(i) }} / {{ m.questions.length }}</strong></li>
            }
          </ul>
          @if (saved().length) {
            <p class="small">{{ i18n.t('vm.saved', { n: saved().length }) }} <strong dir="auto">{{ saved().join(' · ') }}</strong></p>
          }
        </app-game-end>
      </div>
    } @else if (round(); as rd) {
      <header class="gbar g-voicemail">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="phone" [size]="18" /> {{ i18n.t('game.voicemail.title') }}</span>
        <span class="gbar-stat">✓ {{ totalCorrect() }} / {{ totalQuestions() }}</span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="vm g-voicemail">
        <nav class="vm-inbox" [attr.aria-label]="i18n.t('vm.inbox')">
          <h2><span>{{ i18n.t('vm.inbox') }}</span><span>{{ unread() }}</span></h2>
          @for (m of rd.messages; track $index; let i = $index) {
            <button type="button" class="vm-msg" [class.on]="i === current()" (click)="open(i)" [attr.aria-current]="i === current()">
              <span class="vm-avatar" aria-hidden="true">{{ m.caller.charAt(0) }}</span>
              <span class="vm-who"><strong dir="auto">{{ m.caller }}</strong><small>{{ duration(m.transcript) }}</small></span>
              @if (messageDone(i)) { <span class="vm-tally">{{ correctIn(i) }}/{{ m.questions.length }}</span> }
              @else if (!plays()[i]) { <span class="vm-dot" [attr.aria-label]="i18n.t('vm.new')"></span> }
            </button>
          }
        </nav>

        @let m = rd.messages[current()];
        @let i = current();
        <section class="vm-player">
          <div class="vm-call">
            <button type="button" class="vm-play" [class.live]="playing()" (click)="play()" [disabled]="!canPlay()"
                    [attr.aria-label]="preparing() ? i18n.t('load.voice') : playing() ? i18n.t('vm.stop') : i18n.t('vm.play')">
              @if (preparing()) { <app-voice-prep [size]="34" /> }
              @else { <app-icon [name]="playing() ? 'stop' : 'volume'" [size]="34" /> }
            </button>
            <div>
              <h3 dir="auto">{{ m.caller }}</h3>
              <div class="vm-wave" [class.live]="playing()" aria-hidden="true">
                @for (h of bars(m.transcript); track $index) { <i [style.height.%]="h" [style.animation-delay.ms]="($index * 70) % 600"></i> }
              </div>
              <div class="vm-tools">
                @if (!messageDone(i)) {
                  <span class="vm-plays" [attr.aria-label]="i18n.t('vm.playsLeft', { n: playsLeft() })">
                    {{ i18n.t('vm.listens') }} @for (p of [0, 1, 2]; track p) { <i [class.used]="p < (plays()[i] ?? 0)"></i> }
                  </span>
                } @else { <span class="muted">{{ i18n.t('vm.replayFree') }}</span> }
                <button type="button" class="vm-slow" [attr.aria-pressed]="slow()" (click)="slow.set(!slow())">
                  <app-icon name="slow" [size]="16" /> {{ i18n.t('vm.slow') }}
                </button>
              </div>
            </div>
          </div>

          <div class="vm-qs" [class.locked]="!heard(i)">
            @if (!heard(i)) { <div class="vm-lock"><span>🎧 {{ i18n.t('vm.listenFirst') }}</span></div> }
            @for (q of m.questions; track $index; let qi = $index) {
              @let a = answer(i, qi);
              <div class="vm-q">
                <p dir="auto">{{ qi + 1 }}. {{ q.question }}</p>
                <div class="vm-opts">
                  @for (o of q.options; track $index; let oi = $index) {
                    <button type="button" class="vm-opt" dir="auto" (click)="choose(i, qi, oi)"
                            [class.right]="a && a.result.answer === oi" [class.wrong]="a && a.choice === oi && !a.result.correct"
                            [disabled]="!!a || pending().has(i + '-' + qi) || !heard(i)">{{ o }}</button>
                  }
                </div>
                @if (a) {
                  <p class="vm-proof" role="status">{{ a.result.correct ? '✓ ' + i18n.t('vm.right') : '✗ ' + i18n.t('vm.wrong') }}
                    @if (a.result.evidence) { · {{ i18n.t('vm.heard') }} <em dir="auto">« {{ a.result.evidence }} »</em> }</p>
                }
              </div>
            }
          </div>

          @if (messageDone(i) || !speech.canSpeak) {
            <div class="vm-script">
              <span class="eyebrow">{{ i18n.t('vm.transcript') }}</span>
              <p dir="auto">@for (s of script(i); track $index) {@if (s.mark) {<mark>{{ s.text }}</mark>} @else {<ng-container>{{ s.text }}</ng-container>}}</p>
            </div>
          }
          @if (messageDone(i)) {
            @if (m.keyPhrase) {
              <div class="vm-key">
                <span><small>{{ i18n.t('vm.keep') }}</small><strong dir="auto">{{ m.keyPhrase }}</strong><small dir="auto">{{ m.keyTranslation }}</small></span>
                <button type="button" (click)="say(m.keyPhrase)" [attr.aria-label]="i18n.t('natural.listen')"><app-icon name="volume" [size]="18" /></button>
              </div>
            }
            <button type="button" class="primary vm-next" (click)="next()">
              {{ allDone() ? i18n.t('games.seeScore') : i18n.t('vm.nextMessage') }}
            </button>
          }
        </section>
      </div>
    }
  `,
})
export class GameVoicemailPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<VoicemailRound | null>(null);
  loading = signal(false);
  current = signal(0);
  plays = signal<(number | undefined)[]>([]);
  slow = signal(false);
  answers = signal(new Map<string, Answered>());
  pending = signal(new Set<string>());
  end = signal<FinishResult | null>(null);
  saved = signal<string[]>([]);
  error = signal<string | null>(null);

  private text = computed(() => this.round()?.messages[this.current()]?.transcript ?? '');
  playing = computed(() => !!this.text() && this.speech.speakingText() === this.text() && this.speech.preparingText() !== this.text());
  preparing = computed(() => !!this.text() && this.speech.preparingText() === this.text());
  playsLeft = computed(() => PLAYS - (this.plays()[this.current()] ?? 0));
  canPlay = computed(() => this.playing() || this.messageDone(this.current()) || this.playsLeft() > 0);
  totalQuestions = computed(() => this.round()?.messages.reduce((n, m) => n + m.questions.length, 0) ?? 0);
  totalCorrect = computed(() => [...this.answers().values()].filter(a => a.result.correct).length);
  unread = computed(() => this.round()?.messages.filter((_, i) => !this.plays()[i]).length ?? 0);
  allDone = computed(() => !!this.round()?.messages.every((_, i) => this.messageDone(i)));

  ngOnDestroy() { this.speech.stopSpeaking(); }

  async start() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const rd = await this.games.startVoicemail();
      this.plays.set(rd.messages.map(() => 0));
      this.round.set(rd);
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  replay() {
    this.speech.stopSpeaking();
    this.round.set(null); this.end.set(null); this.current.set(0); this.answers.set(new Map()); this.saved.set([]);
    this.start();
  }

  open(i: number) { this.speech.stopSpeaking(); this.current.set(i); }

  play() {
    const rd = this.round();
    if (!rd) return;
    const i = this.current();
    if (this.playing() || this.preparing()) { this.speech.stopSpeaking(); return; }
    if (!this.canPlay()) return;
    if (!this.messageDone(i)) this.plays.update(p => p.map((n, k) => (k === i ? (n ?? 0) + 1 : n)));
    else if (!this.plays()[i]) this.plays.update(p => p.map((n, k) => (k === i ? 1 : n)));
    this.speech.speak(rd.messages[i].transcript, rd.language, this.auth.profile()?.level, this.slow());
  }

  heard = (i: number) => (this.plays()[i] ?? 0) > 0 || !this.speech.canSpeak;
  answer = (m: number, q: number) => this.answers().get(`${m}-${q}`) ?? null;
  messageDone = (i: number) => !!this.round()?.messages[i]?.questions.every((_, q) => this.answers().has(`${i}-${q}`));
  correctIn = (i: number) => this.round()?.messages[i]?.questions.filter((_, q) => this.answer(i, q)?.result.correct).length ?? 0;

  async choose(m: number, q: number, choice: number) {
    const rd = this.round();
    const key = `${m}-${q}`;
    if (!rd || this.answers().has(key) || this.pending().has(key)) return;
    this.pending.update(s => new Set(s).add(key));
    this.error.set(null);
    try {
      const result = await this.games.answerVoicemail(rd.id, m, q, choice);
      this.answers.update(a => new Map(a).set(key, { choice, result }));
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.pending.update(s => { const n = new Set(s); n.delete(key); return n; }); }
  }

  /** Transcription avec les passages qui donnaient les réponses. */
  script(i: number) {
    const m = this.round()!.messages[i];
    return highlight(m.transcript, m.questions.map((_, q) => this.answer(i, q)?.result.evidence ?? ''));
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    this.speech.stopSpeaking();
    const todo = rd.messages.findIndex((_, i) => !this.messageDone(i));
    if (todo >= 0) { this.current.set(todo); return; }
    try {
      // Les expressions des messages mal compris rejoignent le carnet (côté serveur) : on les montre.
      this.saved.set(rd.messages.filter((m, i) => m.keyPhrase && this.correctIn(i) < m.questions.length).map(m => m.keyPhrase!).slice(0, 3));
      this.end.set(await this.games.finish('voicemail', rd.id, 0));
    } catch (e) { this.error.set(apiError(e)); }
  }

  say(text: string) { this.speech.speak(text, this.round()?.language ?? 'en', this.auth.profile()?.level); }

  /** Durée approximative du message (2,4 mots par seconde). */
  duration(text: string) {
    const s = Math.max(5, Math.round(text.split(/\s+/).length / 2.4));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** Onde stylisée, propre à chaque message (dérivée de ses mots). */
  bars(text: string) {
    return text.split(/\s+/).slice(0, 34).map(w => 25 + ((w.length * 37 + w.charCodeAt(0) * 13) % 75));
  }
}
