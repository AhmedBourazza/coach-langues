import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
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
import { GameIntroComponent } from './game-intro.component';
import { TranscribingComponent } from '../core/wait-icons.component';

const HINTS = 3;

/**
 * Qui suis-je ? : un tableau d'enquête. La carte mystère et sa catégorie, 20 jetons de question, 3 enveloppes d'indice.
 * Chaque question posée devient une fiche épinglée dans la colonne de sa réponse (oui / non / parfois) : le joueur
 * voit d'un coup d'œil ce qu'il sait déjà. Les fausses pistes sont barrées. La dernière réponse s'affiche en tampon,
 * avec la correction complète de la question.
 */
@Component({
  selector: 'app-game-whoami',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, DiffTextComponent, GameEndComponent, GameIntroComponent, TranscribingComponent],
  styles: [`
    :host { display: block; max-width: 1040px; margin: 0 auto; }
    .wa { display: grid; grid-template-columns: 280px 1fr; gap: 22px; align-items: start; }
    .wa-side { display: grid; gap: 16px; position: sticky; top: 90px; }
    .wa-card { aspect-ratio: 3 / 3.4; perspective: 900px; }
    .wa-card-in { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform .8s cubic-bezier(.3, 1.3, .5, 1); }
    .wa-card.flip .wa-card-in { transform: rotateY(180deg); }
    .wa-face { position: absolute; inset: 0; backface-visibility: hidden; border-radius: 22px; display: grid; place-content: center; justify-items: center; gap: 10px;
      padding: 18px; text-align: center; color: var(--on-accent); border: 2px solid var(--ink); box-shadow: 6px 6px 0 var(--ink); }
    .wa-front { background: repeating-linear-gradient(45deg, transparent 0 14px, rgba(255,255,255,.06) 14px 28px), linear-gradient(150deg, var(--g2), var(--gd)); }
    .wa-front b { font-family: var(--display); font-size: 6rem; line-height: 1; text-shadow: 0 4px 0 rgba(0,0,0,.25); animation: wa-bob 3s ease-in-out infinite; }
    @keyframes wa-bob { 50% { transform: translateY(-6px) rotate(-4deg); } }
    .wa-cat { padding: 4px 12px; border-radius: var(--radius-pill); background: rgba(0,0,0,.25); font-size: .88rem; font-weight: 700; }
    .wa-back { transform: rotateY(180deg); background: var(--paper-2); color: var(--ink); }
    .wa-back strong { font-family: var(--display); font-size: 2.3rem; line-height: 1.1; color: var(--g1); overflow-wrap: anywhere; }
    .wa-tokens { display: flex; flex-wrap: wrap; gap: 5px; }
    .wa-tokens i { width: 14px; height: 14px; border-radius: 50%; background: var(--g1); transition: transform .3s, background .3s; }
    .wa-tokens i.used { background: transparent; box-shadow: inset 0 0 0 1.5px var(--rule); transform: scale(.75); }
    .wa-count { margin: 6px 0 0; font-family: var(--mono); font-size: .8rem; }
    .wa-hints { display: grid; gap: 8px; }
    .wa-env { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; border: 1.5px dashed var(--g1); background: transparent;
      color: inherit; font: inherit; text-align: start; cursor: pointer; transition: background .2s;
      &:hover:not(:disabled) { background: color-mix(in srgb, var(--g2) 15%, transparent); } &:disabled { opacity: .45; cursor: default; } }
    .wa-env.open { border-style: solid; background: color-mix(in srgb, var(--mustard) 22%, var(--paper-2)); cursor: default; animation: wa-open .4s ease; }
    @keyframes wa-open { from { transform: rotateX(70deg); } }
    .wa-board { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; min-width: 0; }
    .wa-ask { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 14px; border-radius: 18px; background: var(--paper-2); border: 1.5px solid var(--ink); box-shadow: 4px 4px 0 var(--g2); }
    .wa-ask-row { display: flex; gap: 8px; align-items: center; }
    .wa-ask input { flex: 1; min-width: 0; }
    .wa-last { display: grid; grid-template-columns: auto 1fr; gap: 16px; align-items: start; }
    .wa-stamp { font-family: var(--display); font-weight: 800; font-size: 1.6rem; padding: 8px 16px; border: 3px solid currentColor; border-radius: 10px;
      transform: rotate(-8deg); text-transform: uppercase; animation: wa-stamp .45s cubic-bezier(.2, 1.6, .4, 1) both; white-space: nowrap; }
    .wa-stamp.yes, .wa-stamp.win { color: var(--sage); } .wa-stamp.no, .wa-stamp.miss { color: var(--danger-ink); } .wa-stamp.sometimes, .wa-stamp.unclear { color: var(--mustard-ink); }
    @keyframes wa-stamp { from { opacity: 0; transform: rotate(-8deg) scale(2.2); } }
    .wa-lanes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .wa-lane { min-height: 110px; padding: 10px; border-radius: 16px; background: color-mix(in srgb, var(--lane) 9%, var(--paper-2)); border-top: 4px solid var(--lane); }
    .wa-lane.yes { --lane: var(--sage); } .wa-lane.no { --lane: var(--danger-ink); } .wa-lane.maybe { --lane: var(--mustard-ink); }
    .wa-lane h3 { margin: 0 0 8px; font-size: .78rem; font-family: var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--lane); }
    .wa-note { margin: 0 0 8px; padding: 8px 10px; border-radius: 8px; background: var(--paper); font-size: .92rem; line-height: 1.35;
      box-shadow: 0 1px 0 var(--rule), 2px 3px 0 color-mix(in srgb, var(--lane) 25%, transparent); animation: wa-pin .35s ease both; overflow-wrap: anywhere; }
    .wa-note:nth-child(even) { transform: rotate(.8deg); } .wa-note:nth-child(odd) { transform: rotate(-.6deg); }
    @keyframes wa-pin { from { opacity: 0; transform: translateY(-14px) rotate(4deg); } }
    .wa-misses { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: .9rem; }
    .wa-misses s { padding: 3px 10px; border-radius: var(--radius-pill); background: var(--paper-3); text-decoration-color: var(--danger-ink); text-decoration-thickness: 2px; }
    .wa-end { display: grid; grid-template-columns: 260px 1fr; gap: 26px; align-items: start; }
    .wa-review { display: grid; gap: 12px; text-align: start; width: 100%; }
    @media (max-width: 820px) {
      .wa, .wa-end { grid-template-columns: minmax(0, 1fr); }
      .wa-side { position: static; grid-template-columns: 120px 1fr; align-items: start; gap: 12px; }
      .wa-card { grid-row: span 2; }
      .wa-front b { font-size: 3.4rem; } .wa-back strong { font-size: 1.3rem; } .wa-cat { font-size: .72rem; }
      .wa-hints { grid-column: 1 / -1; grid-template-columns: repeat(3, 1fr); }
      .wa-env { flex-direction: column; text-align: center; font-size: .82rem; padding: 8px; }
      .wa-lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); } .wa-lane.maybe { grid-column: 1 / -1; min-height: 0; }
      .wa-end .wa-card { max-width: 220px; justify-self: center; }
    }
    /* Le personnage réfléchit à la question : la carte hésite, le « ? » s'agite. */
    .wa-card.thinking .wa-card-in { animation: wa-think 1.2s ease-in-out infinite; }
    .wa-card.thinking .wa-front b { animation: wa-q .5s ease-in-out infinite alternate; }
    @keyframes wa-think { 0%, 100% { transform: rotateY(0); } 25% { transform: rotateY(-14deg); } 75% { transform: rotateY(14deg); } }
    @keyframes wa-q { from { transform: scale(.92) rotate(-6deg); } to { transform: scale(1.08) rotate(6deg); } }
    .wa-thinking { display: inline-flex; align-items: center; gap: 10px; margin: 0; font-weight: 700; color: var(--g1); }
    .wa-thinking i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: typing 1.1s ease-in-out infinite; }
    .wa-thinking i:nth-child(2) { animation-delay: .15s; } .wa-thinking i:nth-child(3) { animation-delay: .3s; }
    .wa-dots { display: inline-flex; gap: 4px; }
    @media (prefers-reduced-motion: reduce) { .wa-front b, .wa-note, .wa-stamp, .wa-env.open, .wa-card.thinking .wa-card-in, .wa-thinking i { animation: none; } .wa-card-in { transition: none; } }
  `],
  template: `
    @if (!round()) {
      <app-game-intro game="whoami" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-whoami gm-finish">
        <h1 class="gm-finish-title">{{ solved() ? i18n.t('wa.solvedIn', { n: turns().length }) : i18n.t('games.itWas') }}</h1>
        <div class="wa-end">
          <div class="wa-card flip">
            <div class="wa-card-in">
              <div class="wa-face wa-front"><b>?</b></div>
              <div class="wa-face wa-back"><span class="eyebrow">{{ round()!.category }}</span><strong dir="auto">{{ secret() }}</strong></div>
            </div>
          </div>
          <app-game-end [result]="r" (replay)="start()">
            <p class="small">{{ i18n.t('wa.stats', { q: questionsUsed(), h: hints().length }) }}</p>
            @if (reviewed().length) {
              <div class="wa-review">
                <h2 class="eyebrow">{{ i18n.t('wa.yourQuestions') }}</h2>
                @for (t of reviewed(); track $index) {
                  <app-correction [original]="t.original" [corrections]="t.corrections" [corrected]="t.corrected" [spoken]="t.spoken" />
                }
              </div>
            }
          </app-game-end>
        </div>
      </div>
    } @else {
      @let rd = round()!;
      <header class="gbar g-whoami">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="question" [size]="18" /> {{ i18n.t('game.whoami.title') }}</span>
        <button type="button" class="link gbar-stat" (click)="giveUp()" [disabled]="busy()">{{ i18n.t('games.giveUp') }}</button>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="wa g-whoami">
        <aside class="wa-side">
          <div class="wa-card" [class.thinking]="busy()">
            <div class="wa-card-in"><div class="wa-face wa-front"><b>?</b><span class="wa-cat" dir="auto">{{ rd.category }}</span></div></div>
          </div>
          <div>
            <div class="wa-tokens" role="img" [attr.aria-label]="i18n.t('games.questionsLeft', { n: left() })">
              @for (t of tokens(); track $index) { <i [class.used]="t"></i> }
            </div>
            <p class="wa-count">{{ i18n.t('games.questionsLeft', { n: left() }) }}</p>
          </div>
          <div class="wa-hints">
            @for (n of [0, 1, 2]; track n) {
              @if (hints()[n]; as h) {
                <div class="wa-env open" dir="auto">💡 {{ h }}</div>
              } @else {
                <button type="button" class="wa-env" (click)="hint()" [disabled]="busy() || n !== hints().length">
                  ✉️ {{ i18n.t('wa.hint', { n: n + 1 }) }}
                </button>
              }
            }
          </div>
        </aside>

        <section class="wa-board">
          <form class="wa-ask" (ngSubmit)="ask()">
            @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
            <label class="eyebrow" for="wa-q">{{ i18n.t('games.whoamiHelp') }}</label>
            <div class="wa-ask-row">
              <input id="wa-q" name="q" [(ngModel)]="text" maxlength="300" autocomplete="off" [placeholder]="i18n.t('games.askPlaceholder')" [disabled]="busy() || speech.transcribing()" />
              @if (speech.canListen) {
                <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy() || speech.transcribing()"
                        [attr.aria-label]="micLabel()">
                  @if (speech.transcribing()) { <app-transcribing /> } @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" /> }
                </button>
              }
              <button type="submit" class="primary" [disabled]="busy() || !text.trim()">{{ i18n.t('games.ask') }}</button>
            </div>
          </form>
          @if (busy()) {
            <p class="wa-thinking" role="status"><span class="wa-dots" aria-hidden="true"><i></i><i></i><i></i></span> {{ i18n.t('game.whoami.thinking') }}</p>
          }

          @if (last(); as l) {
            <div class="wa-last" aria-live="polite">
              <span class="wa-stamp" [class]="'wa-stamp ' + stampClass(l)">{{ i18n.t(answerKey(l)) }}</span>
              <app-correction [original]="l.original" [corrections]="l.corrections" [corrected]="l.corrected" [spoken]="l.spoken" />
            </div>
          }

          <div class="wa-lanes">
            @for (lane of lanes; track lane.id) {
              <div class="wa-lane" [class]="'wa-lane ' + lane.id">
                <h3>{{ i18n.t(lane.title) }} · {{ inLane(lane.id).length }}</h3>
                @for (t of inLane(lane.id); track $index) {
                  <p class="wa-note" dir="auto">@if (t.spoken) { <app-icon name="mic" [size]="12" /> }<app-diff-text [text]="t.original" [other]="t.corrected" /></p>
                }
              </div>
            }
          </div>

          @if (misses().length) {
            <div class="wa-misses"><span class="muted">{{ i18n.t('wa.notIt') }}</span>
              @for (m of misses(); track $index) { <s dir="auto">{{ m.original }}</s> }
            </div>
          }
        </section>
      </div>
    }
  `,
})
export class GameWhoAmIPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  round = signal<WhoAmIRound | null>(null);
  loading = signal(false);
  turns = signal<AskResult[]>([]);
  hints = signal<string[]>([]);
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

  lanes: { id: 'yes' | 'no' | 'maybe'; title: TextKey }[] = [
    { id: 'yes', title: 'games.answer.yes' }, { id: 'no', title: 'games.answer.no' }, { id: 'maybe', title: 'wa.maybe' },
  ];
  questions = computed(() => this.turns().filter(t => t.kind === 'question'));
  misses = computed(() => this.turns().filter(t => t.kind === 'guess' && !t.solved));
  last = computed(() => this.turns().at(-1) ?? null);
  questionsUsed = computed(() => (this.round()?.maxQuestions ?? 20) - this.left());
  tokens = computed(() => Array.from({ length: this.round()?.maxQuestions ?? 20 }, (_, i) => i < this.questionsUsed()));
  reviewed = computed(() => this.turns().filter(t => t.corrections.length > 0));

  ngOnDestroy() { this.speech.stopListening(); }

  inLane(id: 'yes' | 'no' | 'maybe') {
    return this.questions().filter(t => (id === 'maybe' ? t.answer === 'sometimes' || t.answer === 'unclear' : t.answer === id));
  }

  async start() {
    this.loading.set(true);
    this.round.set(null);
    this.turns.set([]); this.hints.set([]); this.secret.set(null); this.solved.set(false); this.end.set(null);
    this.error.set(null); this.answerError.set(null); this.text = ''; this.spoken = false;
    try {
      const rd = await this.games.startWhoAmI();
      this.left.set(rd.maxQuestions);
      this.round.set(rd);
    } catch (e) { this.round.set(null); this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  answerKey(r: AskResult): TextKey {
    if (r.kind === 'guess') return r.solved ? 'wa.stampWin' : 'wa.stampMiss';
    return `games.answer.${r.answer}` as TextKey;
  }
  stampClass = (r: AskResult) => (r.kind === 'guess' ? (r.solved ? 'win' : 'miss') : r.answer);

  async ask() {
    const rd = this.round();
    const text = this.text.trim();
    if (!rd || !text || this.busy()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    try {
      const r = await this.games.ask(rd.id, text, this.spoken);
      this.turns.update(t => [...t, r]);
      this.spoken = false;
      this.left.set(r.questionsLeft);
      this.text = '';
      // Laisser le tampon s'afficher avant de retourner la carte.
      if (r.over) setTimeout(() => this.finish(r), r.solved ? 900 : 400);
    } catch (e) { this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage)); }
    finally { this.busy.set(false); }
  }

  async hint() {
    const rd = this.round();
    if (!rd || this.hints().length >= HINTS) return;
    try { this.hints.update(x => [...x, '…']); const h = await this.games.hint(rd.id); this.hints.update(x => [...x.slice(0, -1), h.hint]); }
    catch (e) { this.hints.update(x => x.slice(0, -1)); this.error.set(apiError(e)); }
  }

  async giveUp() {
    const rd = this.round();
    if (!rd) return;
    try { await this.finish(await this.games.giveUp(rd.id)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  /** Le bouton du micro dit ce qu'il fait : dicter, arrêter, ou attendre le texte. */
  micLabel() {
    return this.i18n.t(this.speech.transcribing() ? 'dictation.transcribing' : this.speech.listening() ? 'scene.stopDictation' : 'scene.speak');
  }

  async mic() {
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    try { await this.speech.listen(this.auth.profile()?.targetLanguage ?? 'en', heard => { this.text = heard; this.spoken = true; }); }
    catch (e) { this.error.set((e as Error).message); }
  }

  private async finish(r: AskResult) {
    this.secret.set(r.secret);
    this.solved.set(r.solved);
    try { this.end.set(await this.games.finish('whoami', this.round()!.id, 0)); }
    catch (e) { this.error.set(apiError(e)); }
  }
}
