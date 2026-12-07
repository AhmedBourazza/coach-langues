import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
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
import { GameIntroComponent } from './game-intro.component';
import { TranscribingComponent, VoicePrepComponent } from '../core/wait-icons.component';
import { CorrectionComponent } from '../core/correction.component';

/**
 * L'Interprète : une mission en plusieurs étapes. En haut, l'itinéraire des situations (chaque étape prend la couleur
 * du verdict). Au centre, la cabine : la personne parle dans la langue maternelle, l'apprenant transmet dans la langue
 * apprise, à l'écrit ou à la voix. Le verdict s'affiche sur une jauge de sens, avec les points gagnés, la correction
 * et une bonne traduction à écouter.
 */
@Component({
  selector: 'app-game-interpreter',
  imports: [FormsModule, RouterLink, IconComponent, GameEndComponent, GameIntroComponent, CorrectionComponent, TranscribingComponent, VoicePrepComponent],
  styles: [`
    :host { display: block; max-width: 900px; margin: 0 auto; }
    .ip-route { display: flex; align-items: center; margin: 4px 0 18px; overflow-x: auto; padding: 6px 2px; }
    .ip-stop { flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: .8rem;
      border: 2px solid var(--rule); background: var(--paper-2); color: var(--ink-soft); transition: all .3s; }
    .ip-stop.on { border-color: var(--g1); color: var(--g1); box-shadow: 0 0 0 4px color-mix(in srgb, var(--g2) 30%, transparent); transform: scale(1.12); }
    .ip-stop.correct { background: var(--sage); border-color: var(--sage); color: var(--on-sage); }
    .ip-stop.partial { background: #b7791f; border-color: #b7791f; color: var(--on-accent); } .ip-stop.wrong { background: var(--danger); border-color: var(--danger); color: var(--on-accent); }
    .ip-link { flex: 1; min-width: 12px; height: 2px; background: repeating-linear-gradient(90deg, var(--rule) 0 6px, transparent 6px 10px); }
    .ip-booth { display: grid; grid-template-columns: 1fr 56px 1fr; align-items: stretch; gap: 0; }
    .ip-side { padding: 18px 20px; border-radius: 20px; display: grid; align-content: start; gap: 8px; min-width: 0; }
    .ip-them { background: var(--paper-2); border: 1.5px solid var(--rule); animation: ip-in .4s ease both; }
    .ip-you { background: color-mix(in srgb, var(--g2) 12%, var(--paper-2)); border: 2px solid var(--g1); box-shadow: 5px 5px 0 var(--g1); }
    @keyframes ip-in { from { opacity: 0; transform: translateX(-16px); } }
    .ip-who { display: flex; align-items: center; gap: 8px; font-family: var(--mono); font-size: .72rem; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-soft); }
    .ip-avatar { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: var(--ink); color: var(--on-ink); flex: none; }
    .ip-you .ip-avatar { background: var(--gd); color: var(--on-accent); }
    .ip-quote { margin: 0; font-family: var(--display); font-size: 1.35rem; line-height: 1.4; }
    .ip-relay { display: grid; place-items: center; color: var(--g1); }
    .ip-relay span { position: relative; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--paper-2); border: 2px solid var(--g1); }
    .ip-relay.busy .icon { animation: ip-pass 1.1s ease-in-out infinite; }
    .ip-relay.busy span::after { content: ''; position: absolute; inset: -2px; border-radius: 50%; border: 2px solid var(--g1); animation: ip-ripple 1.1s ease-out infinite; }
    @keyframes ip-pass { 0% { transform: translateX(-9px); opacity: 0; } 30%, 70% { opacity: 1; } 100% { transform: translateX(9px); opacity: 0; } }
    @keyframes ip-ripple { from { transform: scale(1); opacity: .7; } to { transform: scale(1.6); opacity: 0; } }
    :host-context([dir='rtl']) .ip-relay.busy .icon { animation-direction: reverse; }
    .ip-you textarea { width: 100%; min-height: 96px; resize: vertical; font-family: var(--display); font-size: 1.15rem; background: var(--paper); }
    .ip-actions { display: flex; justify-content: flex-end; gap: 8px; align-items: center; }
    .ip-said { margin: 0; font-family: var(--display); font-size: 1.15rem; }
    .ip-result { display: grid; gap: 14px; margin-top: 18px; }
    .ip-meter { display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: center; padding: 16px 18px; border-radius: 18px; background: var(--paper-2); border: 1.5px solid var(--rule); }
    .ip-scale { position: relative; height: 14px; border-radius: var(--radius-pill); background: linear-gradient(90deg, #c62828 0 33%, #b7791f 33% 66%, var(--sage) 66%); margin: 10px 0 6px; }
    .ip-needle { position: absolute; top: -7px; width: 6px; height: 28px; margin-left: -3px; border-radius: 3px; background: var(--ink); box-shadow: 0 0 0 3px var(--paper-2);
      transition: left .9s cubic-bezier(.3, 1.5, .5, 1); }
    .ip-labels { display: flex; justify-content: space-between; font-size: .75rem; color: var(--ink-soft); }
    .ip-meter strong { font-family: var(--display); font-size: 1.15rem; } .ip-meter p { margin: 4px 0 0; }
    .ip-gain { font-family: var(--display); font-size: 2.2rem; font-weight: 800; color: var(--g1); animation: ip-gain .6s cubic-bezier(.2, 1.6, .4, 1) both; }
    @keyframes ip-gain { from { transform: translateY(14px) scale(.5); opacity: 0; } }
    .ip-recap { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; width: 100%; text-align: start; }
    .ip-recap li { display: grid; grid-template-columns: 30px 1fr; gap: 10px; padding: 12px 14px; border-radius: 14px; background: var(--paper-2); border: 1px solid var(--rule); }
    .ip-recap p { margin: 0; } .ip-recap .ref { font-family: var(--display); font-weight: 600; }
    @media (max-width: 720px) {
      .ip-booth { grid-template-columns: minmax(0, 1fr); } .ip-relay { height: 44px; } .ip-relay span { transform: rotate(90deg); width: 38px; height: 38px; }
      .ip-quote { font-size: 1.15rem; }
    }
    @media (prefers-reduced-motion: reduce) { .ip-them, .ip-gain, .ip-relay.busy .icon, .ip-relay.busy span::after { animation: none; } .ip-needle { transition: none; } }
  `],
  template: `
    @if (!round()) {
      <app-game-intro game="interpreter" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-interpreter gm-finish">
        <h1 class="gm-finish-title"><app-icon name="headset" [size]="28" /> {{ i18n.t('ip.missionDone') }}</h1>
        <app-game-end [result]="r" (replay)="start()">
          @if (missed() > 0) { <p class="small">{{ i18n.t('games.missedSaved', { n: missed() }) }}</p> }
          <ul class="ip-recap">
            @for (x of results(); track $index) {
              <li>
                <span>{{ icon(x.meaning) }}</span>
                <div>
                  <p class="small muted" dir="auto">{{ round()!.items[x.index].source }}</p>
                  <p dir="auto">{{ x.original }}</p>
                  @if (x.meaning !== 'correct' || x.corrections.length) { <p class="ref" dir="auto">→ {{ x.natural || x.reference }}</p> }
                </div>
              </li>
            }
          </ul>
        </app-game-end>
      </div>
    } @else {
      @let rd = round()!;
      @let item = rd.items[index()];
      <header class="gbar g-interpreter">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="headset" [size]="18" /> {{ i18n.t('game.interpreter.title') }}</span>
        <span class="gbar-stat">{{ total() }} pts</span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="g-interpreter">
        <nav class="ip-route" [attr.aria-label]="i18n.t('games.phrase', { pos: index() + 1, total: rd.items.length })">
          @for (x of rd.items; track $index; let i = $index) {
            @if (i > 0) { <span class="ip-link"></span> }
            <span [class]="'ip-stop ' + (results()[i]?.meaning ?? '')" [class.on]="i === index()">
              {{ results()[i] ? icon(results()[i]!.meaning) : i + 1 }}
            </span>
          }
        </nav>

        @for (c of [item]; track index()) {
          <div class="ip-booth">
            <section class="ip-side ip-them">
              <span class="ip-who"><span class="ip-avatar"><app-icon name="user" [size]="16" /></span><span dir="auto">{{ c.context }}</span></span>
              <p class="ip-quote" dir="auto">« {{ c.source }} »</p>
            </section>
            <div class="ip-relay" [class.busy]="busy()" aria-hidden="true"><span><app-icon name="send" [size]="20" /></span></div>
            <section class="ip-side ip-you">
              <span class="ip-who"><span class="ip-avatar"><app-icon name="headset" [size]="16" /></span>{{ i18n.t('games.translateInto', { lang: targetName() }) }}</span>
              @if (!result()) {
                <form (ngSubmit)="submit()" class="ip-form">
                  @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
                  <textarea name="t" [(ngModel)]="text" maxlength="500" [placeholder]="i18n.t('games.yourTranslation')" [attr.aria-label]="i18n.t('games.yourTranslation')"
                            [disabled]="busy() || speech.transcribing()" (keydown.enter)="$event.preventDefault(); submit()"></textarea>
                  <div class="ip-actions">
                    @if (speech.canListen) {
                      <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy() || speech.transcribing()"
                              [attr.aria-label]="micLabel()">
                        @if (speech.transcribing()) { <app-transcribing /> } @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" /> }
                      </button>
                    }
                    <button type="submit" class="primary" [disabled]="busy() || !text.trim()">
                      {{ busy() ? i18n.t('ip.relaying') : i18n.t('ip.relay') }}
                    </button>
                  </div>
                </form>
              } @else {
                <p class="ip-said" dir="auto">@if (result()!.spoken) { <app-icon name="mic" [size]="14" /> } {{ result()!.original }}</p>
              }
            </section>
          </div>
        }

        @if (result(); as r) {
          <div class="ip-result">
            <div class="ip-meter" aria-live="polite">
              <div>
                <strong>{{ i18n.t(verdictKey(r.meaning)) }}</strong>
                <div class="ip-scale" aria-hidden="true"><span class="ip-needle" [style.left.%]="needle()"></span></div>
                <div class="ip-labels" aria-hidden="true"><span>{{ i18n.t('ip.lost') }}</span><span>{{ i18n.t('ip.half') }}</span><span>{{ i18n.t('ip.clear') }}</span></div>
                @if (r.meaningNote) { <p dir="auto">{{ r.meaningNote }}</p> }
              </div>
              <span class="ip-gain">+{{ r.points }}</span>
            </div>
            <!-- Sens faux : la phrase n'est pas corrigée, seule la bonne traduction est montrée. -->
            <app-correction [original]="r.original" [corrections]="r.corrections" [natural]="r.natural" [corrected]="r.corrected"
                            [spoken]="r.spoken" [showOriginal]="false" [showPerfect]="r.meaning !== 'wrong'" />
            @if (!r.natural) {
              <div class="sc-natural">
                <span class="sc-natural-tag"><app-icon name="sparkles" [size]="14" /> {{ i18n.t('games.reference') }}</span>
                <p dir="auto">{{ r.reference }}</p>
                @if (speech.canSpeak) {
                  <div class="sc-natural-actions"><button type="button" (click)="say(r.reference)">@if (speech.preparingText() === r.reference) { <app-voice-prep [size]="15" /> } @else { <app-icon [name]="speech.speakingText() === r.reference ? 'stop' : 'volume'" [size]="15" /> } {{ i18n.t('natural.listen') }}</button></div>
                }
              </div>
            }
            <div class="ip-actions">
              <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.items.length ? i18n.t('ip.nextStop') : i18n.t('games.seeScore') }}</button>
            </div>
          </div>
        }
      </div>
    }
  `,
})
export class GameInterpreterPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<InterpreterRound | null>(null);
  loading = signal(false);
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
  /** Position de l'aiguille : le sens (faux / partiel / juste) puis, dans la zone, la qualité de la langue. */
  needle = computed(() => {
    const r = this.result();
    if (!r) return 0;
    const base = r.meaning === 'correct' ? 66 : r.meaning === 'partial' ? 33 : 0;
    return Math.min(97, base + 4 + (r.meaning === 'wrong' ? 12 : (r.points % 60) / 40 * 28));
  });

  ngOnDestroy() { this.speech.stopListening(); this.speech.stopSpeaking(); }

  async start() {
    this.loading.set(true);
    this.round.set(null); this.end.set(null); this.result.set(null); this.results.set([]); this.index.set(0);
    this.error.set(null); this.answerError.set(null); this.text = ''; this.spoken = false;
    try { this.round.set(await this.games.startInterpreter()); }
    catch (e) { this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  verdictKey = (m: string) => (m === 'correct' ? 'games.correct' : m === 'partial' ? 'games.partial' : 'games.wrong') as TextKey;
  icon = (m: string) => (m === 'correct' ? '✓' : m === 'partial' ? '≈' : '✗');

  /** Le bouton du micro dit ce qu'il fait : dicter, arrêter, ou attendre le texte. */
  micLabel() {
    return this.i18n.t(this.speech.transcribing() ? 'dictation.transcribing' : this.speech.listening() ? 'scene.stopDictation' : 'scene.speak');
  }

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
      this.results.update(rs => { const n = [...rs]; n[r.index] = r; return n; });
    } catch (e) { this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage)); }
    finally { this.busy.set(false); }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    this.speech.stopSpeaking();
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

  say(text: string) {
    if (this.speech.speakingText() === text) { this.speech.stopSpeaking(); return; }
    this.speech.speak(text, this.auth.profile()?.targetLanguage ?? 'en', this.auth.profile()?.level);
  }
}
