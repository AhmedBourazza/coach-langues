import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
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
import { GameIntroComponent } from './game-intro.component';
import { TranscribingComponent, VoicePrepComponent } from '../core/wait-icons.component';

/**
 * Répète après moi : un studio d'enregistrement. La liste des pistes (6 phrases) défile en haut avec le meilleur
 * score de chacune ; au centre la console : écouter (égaliseur animé), enregistrer (voyant « ON AIR »), puis la phrase
 * réapparaît mot à mot, en vert ce qui a été bien dit, en rouge ce qui est à retravailler (touchable pour réécouter),
 * avec une jauge circulaire. On peut réenregistrer autant de fois qu'on veut : le meilleur essai compte.
 */
@Component({
  selector: 'app-game-shadowing',
  imports: [RouterLink, IconComponent, GameEndComponent, GameIntroComponent, CostComponent, VoicePrepComponent, TranscribingComponent],
  styles: [`
    :host { display: block; max-width: 880px; margin: 0 auto; }
    .st { border-radius: 26px; padding: 18px; background: radial-gradient(ellipse at 50% 0%, #3a1020, #14090d 70%); color: #f7e9ee; box-shadow: var(--shadow-lg); }
    .st-tracks { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 6px; }
    .st-track { flex: 1; min-width: 70px; padding: 8px 10px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); font-family: var(--mono); font-size: .72rem; }
    .st-track.on { background: rgba(244,63,94,.18); border-color: var(--g2); }
    .st-track b { display: block; font-size: .95rem; } .st-track i { display: block; height: 4px; margin-top: 6px; border-radius: 2px; background: rgba(255,255,255,.12); overflow: hidden; }
    .st-track i span { display: block; height: 100%; background: var(--g2); transition: width .6s ease; }
    .st-air { display: flex; justify-content: center; margin: 14px 0 6px; }
    .st-air span { padding: 4px 14px; border-radius: 6px; font-family: var(--mono); font-weight: 800; letter-spacing: .15em; font-size: .8rem; border: 1.5px solid rgba(255,255,255,.25); color: rgba(255,255,255,.35); }
    .st-air span.live { background: #e11d48; border-color: #e11d48; color: var(--on-accent); box-shadow: 0 0 22px #e11d48; animation: st-blink 1.2s infinite; }
    @keyframes st-blink { 50% { opacity: .65; } }
    .st-line { margin: 10px auto 6px; max-width: 640px; text-align: center; font-family: var(--display); font-size: clamp(1.4rem, 4vw, 2rem); line-height: 1.35; }
    .st-line .ok { color: #86efac; } .st-line .miss { font: inherit; color: #fda4af; background: rgba(244,63,94,.18); border: 0; border-radius: 6px; padding: 0 4px; cursor: pointer; text-decoration: underline dotted; }
    .st-tr { margin: 0 0 18px; text-align: center; color: rgba(247,233,238,.65); font-size: .95rem; }
    .st-deck { display: flex; justify-content: center; align-items: center; gap: 26px; flex-wrap: wrap; }
    .st-btn { display: grid; justify-items: center; gap: 8px; background: none; border: 0; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
    .st-btn:disabled { opacity: .4; cursor: not-allowed; }
    .st-btn:disabled:has(app-transcribing) { opacity: 1; cursor: progress; } /* il attend son texte : pas « indisponible » */
    .st-round { width: 86px; height: 86px; border-radius: 50%; display: grid; place-items: center; border: 2px solid rgba(255,255,255,.3); background: rgba(255,255,255,.06); transition: transform .15s; }
    .st-btn:hover:not(:disabled) .st-round { transform: scale(1.06); }
    .st-rec .st-round { width: 104px; height: 104px; background: radial-gradient(circle at 35% 30%, #fb7185, #be123c); border-color: #fecdd3; }
    .st-rec.live .st-round { animation: st-pulse 1.1s ease-in-out infinite; }
    @keyframes st-pulse { 50% { box-shadow: 0 0 0 16px rgba(225,29,72,.25); } }
    .st-eq { display: flex; gap: 4px; align-items: flex-end; height: 30px; }
    .st-eq i { width: 5px; height: 30%; border-radius: 2px; background: currentColor; }
    .st-eq.live i { animation: st-eq .7s ease-in-out infinite alternate; } .st-eq.live i:nth-child(2) { animation-delay: .2s; } .st-eq.live i:nth-child(3) { animation-delay: .4s; } .st-eq.live i:nth-child(4) { animation-delay: .1s; }
    @keyframes st-eq { to { height: 100%; } }
    .st-ring { --p: 0; width: 86px; height: 86px; border-radius: 50%; display: grid; place-items: center; background: conic-gradient(var(--ring) calc(var(--p) * 1%), rgba(255,255,255,.1) 0);
      transition: --p .8s; } .st-ring span { width: 70px; height: 70px; border-radius: 50%; display: grid; place-items: center; background: #1d0c12; font-family: var(--display); font-size: 1.4rem; font-weight: 800; }
    .st-verdict { text-align: center; margin: 16px 0 0; font-weight: 700; }
    .st-foot { display: flex; justify-content: center; gap: 10px; margin-top: 16px; }
    .st-foot .secondary { color: var(--on-accent); border-color: rgba(255,255,255,.5); background: transparent; }
    .st-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; width: 100%; text-align: start; }
    .st-list li { display: grid; grid-template-columns: 1fr 120px; gap: 12px; align-items: center; padding: 10px 14px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule); }
    .st-list i { height: 8px; border-radius: 4px; background: var(--paper-3); overflow: hidden; } .st-list i span { display: block; height: 100%; background: var(--g1); }
    @media (max-width: 600px) {
      .st { padding: 14px 12px; border-radius: 20px; } .st-deck { gap: 16px; } .st-round { width: 70px; height: 70px; } .st-rec .st-round { width: 88px; height: 88px; }
      .st-list li { grid-template-columns: 1fr 70px; }
    }
    @media (prefers-reduced-motion: reduce) { .st-air span.live, .st-rec.live .st-round, .st-eq.live i { animation: none; } }
  `],
  template: `
    @if (!round()) {
      <app-game-intro game="shadowing" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-shadowing gm-finish">
        <h1 class="gm-finish-title"><app-icon name="repeat" [size]="28" /> {{ i18n.t('st.wrap') }}</h1>
        <app-game-end [result]="r" unit="%" (replay)="start()">
          <ul class="st-list">
            @for (l of round()!.lines; track $index; let i = $index) {
              <li><span dir="auto">{{ l.text }}</span><i role="img" [attr.aria-label]="(best()[i] ?? 0) + '%'"><span [style.width.%]="best()[i] ?? 0"></span></i></li>
            }
          </ul>
        </app-game-end>
      </div>
    } @else {
      @let rd = round()!;
      @let line = rd.lines[index()];
      <header class="gbar g-shadowing">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="repeat" [size]="18" /> {{ i18n.t('game.shadowing.title') }}</span>
        <span class="gbar-stat">{{ i18n.t('st.track', { n: index() + 1, total: rd.lines.length }) }}</span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <section class="st g-shadowing">
        <div class="st-tracks">
          @for (l of rd.lines; track $index; let i = $index) {
            <div class="st-track" [class.on]="i === index()">
              <b>{{ i + 1 }}</b>{{ best()[i] !== undefined ? best()[i] + '%' : '—' }}
              <i><span [style.width.%]="best()[i] ?? 0"></span></i>
            </div>
          }
        </div>

        <div class="st-air"><span [class.live]="speech.listening()">ON AIR</span></div>
        <p class="st-line" dir="auto" aria-live="polite">
          @if (result(); as r) {
            @for (w of r.words; track $index) {
              @if (w.ok) { <span class="ok">{{ w.word }}</span> } @else { <button type="button" class="miss" (click)="play(w.word)">{{ w.word }}</button> }
              {{ ' ' }}
            }
          } @else { {{ line.text }} }
        </p>
        <p class="st-tr" dir="auto">{{ line.translation }}</p>

        <div class="st-deck">
          <button type="button" class="st-btn" (click)="play(line.text)">
            <span class="st-round">
              @if (speech.preparingText() === line.text) { <app-voice-prep [size]="34" /> }
              @else { <span class="st-eq" [class.live]="speech.speakingText() === line.text" aria-hidden="true"><i></i><i></i><i></i><i></i></span> }
            </span>
            {{ speech.preparingText() === line.text ? i18n.t('load.voice') : speech.speakingText() === line.text ? i18n.t('vm.stop') : i18n.t('shadow.listen') }}
          </button>
          <button type="button" class="st-btn st-rec" [class.live]="speech.listening()" [disabled]="speech.transcribing()" (click)="repeat(line.text)">
            <span class="st-round">
              @if (speech.transcribing()) { <app-transcribing [size]="36" /> } @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" [size]="36" /> }
            </span>
            <span>{{ speech.transcribing() ? i18n.t('dictation.transcribing') : speech.listening() ? i18n.t('st.stop') : i18n.t('shadow.repeat') }} <app-cost action="transcribe" /></span>
          </button>
          <div class="st-btn" aria-live="polite">
            <span class="st-ring" [style.--p]="result()?.score ?? 0" [style.--ring]="ringColor()"><span>{{ result() ? result()!.score : '–' }}</span></span>
            {{ i18n.t('st.score') }}
          </div>
        </div>

        @if (result(); as r) {
          <p class="st-verdict">{{ r.other ? i18n.t('say.otherLanguage') : r.score >= 90 ? i18n.t('say.great') : r.score >= 60 ? i18n.t('say.almost') : i18n.t('say.retry') }}</p>
          <div class="st-foot">
            <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.lines.length ? i18n.t('shadow.next') : i18n.t('shadow.finish') }}</button>
          </div>
        }
      </section>
    }
  `,
})
export class GameShadowingPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<ShadowingRound | null>(null);
  loading = signal(false);
  index = signal(0);
  result = signal<{ words: SaidWord[]; score: number; other?: boolean } | null>(null);
  /** Meilleur score de chaque phrase (on peut réessayer). */
  best = signal<(number | undefined)[]>([]);
  end = signal<FinishResult | null>(null);
  error = signal<string | null>(null);

  ringColor = computed(() => {
    const s = this.result()?.score ?? 0;
    return s >= 90 ? '#4ade80' : s >= 60 ? '#fbbf24' : '#fb7185';
  });

  ngOnDestroy() { this.speech.stopSpeaking(); this.speech.stopListening(); }

  async start() {
    this.loading.set(true);
    this.round.set(null); this.end.set(null); this.error.set(null); this.result.set(null);
    this.index.set(0); this.best.set([]);
    try {
      const rd = await this.games.startShadowing();
      this.round.set(rd);
      this.play(rd.lines[0].text);
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  play(text: string) {
    if (this.speech.speakingText() === text) { this.speech.stopSpeaking(); return; }
    this.speech.speak(text, this.round()?.language ?? 'en', this.auth.profile()?.level);
  }

  async repeat(target: string) {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    this.error.set(null);
    this.speech.stopSpeaking();
    const i = this.index();
    try {
      await this.speech.listen(this.round()?.language ?? 'en', (heard, other) => {
        // Dite dans une autre langue (sa traduction, par exemple) : ce n'est pas une répétition, elle ne compte pas.
        const r = other ? { ...compareSpoken(target, heard), score: 0, other } : compareSpoken(target, heard);
        this.result.set(r);
        this.best.update(b => { const n = [...b]; n[i] = Math.max(n[i] ?? 0, r.score); return n; });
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
    this.speech.stopSpeaking();
    const score = Math.round(rd.lines.reduce((n, _, i) => n + (this.best()[i] ?? 0), 0) / rd.lines.length);
    try { this.end.set(await this.games.finish('shadowing', rd.id, score)); }
    catch (e) { this.error.set(apiError(e)); }
  }
}
