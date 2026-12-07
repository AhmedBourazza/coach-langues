import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { FinishResult, GamesService, STORY_STARTERS, StoryResult, answerError } from '../core/games';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { Correction, apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { CorrectionComponent, DiffTextComponent } from '../core/correction.component';
import { GameEndComponent } from './game-end.component';
import { GameIntroComponent } from './game-intro.component';
import { WritingComponent } from '../core/loaders.component';
import { TranscribingComponent, VoicePrepComponent } from '../core/wait-icons.component';

/** text : phrase exacte de l'apprenant (ou de l'IA) ; la version corrigée reste à part. */
interface Line {
  who: 'me' | 'ai'; text: string; corrections: Correction[]; natural: string | null;
  corrected?: string | null; spoken?: boolean; pending?: boolean;
}

/**
 * Histoire à deux voix : un livre écrit à deux plumes. On choisit une couverture, puis l'IA et l'apprenant écrivent
 * chacun leur tour sur la page. Les phrases de l'apprenant gardent leurs fautes surlignées, la correction s'écrit dans
 * la marge. Un ruban compte les phrases restantes. À la fin, le livre se relit dans sa version corrigée, à voix haute.
 */
@Component({
  selector: 'app-game-story',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, DiffTextComponent, GameEndComponent, GameIntroComponent, WritingComponent, TranscribingComponent, VoicePrepComponent],
  styles: [`
    :host { display: block; max-width: 980px; margin: 0 auto; }
    .sb-covers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin: 6px 0 4px; }
    .sb-cover { position: relative; min-height: 190px; padding: 18px 16px 18px 30px; border: 0; border-radius: 6px 14px 14px 6px; text-align: start; cursor: pointer;
      color: var(--on-accent); font: inherit; display: flex; flex-direction: column; justify-content: space-between; box-shadow: 6px 8px 0 rgba(0,0,0,.18);
      background: linear-gradient(90deg, rgba(0,0,0,.28) 0 14px, transparent 14px), var(--cv); transition: transform .25s cubic-bezier(.3, 1.4, .5, 1); }
    .sb-cover:hover:not(:disabled), .sb-cover:focus-visible { transform: translateY(-6px) rotate(-1.5deg); }
    .sb-cover:disabled { opacity: .6; cursor: wait; }
    .sb-cover strong { font-family: var(--display); font-size: 1.3rem; line-height: 1.2; }
    .sb-cover span { font-size: 1.8rem; }
    .sb-cover:nth-child(1) { --cv: linear-gradient(160deg, #0f766e, #134e4a); } .sb-cover:nth-child(2) { --cv: linear-gradient(160deg, #7c2d12, #431407); }
    .sb-cover:nth-child(3) { --cv: linear-gradient(160deg, #312e81, #1e1b4b); }
    .sb-book { position: relative; display: grid; grid-template-columns: 1fr 34px; gap: 0; border-radius: 6px 18px 18px 6px; background: var(--paper-2); color: var(--ink);
      box-shadow: -6px 0 0 var(--g1), var(--shadow-lg); padding: 30px 0 30px 34px; }
    .sb-page { display: grid; gap: 14px; min-width: 0; padding-inline-end: 20px; }
    .sb-title { margin: 0; font-family: var(--display); font-style: italic; font-size: clamp(1.4rem, 3.5vw, 1.9rem); text-align: center; color: var(--g1); }
    .sb-title::after { content: '❦'; display: block; font-style: normal; font-size: 1.1rem; margin-top: 4px; opacity: .6; }
    .sb-row { display: grid; grid-template-columns: 1fr 300px; gap: 18px; align-items: start; animation: sb-ink .6s ease both; }
    @keyframes sb-ink { from { opacity: 0; filter: blur(3px); } }
    .sb-ai { grid-column: 1 / -1; margin: 0; font-family: var(--display); font-size: 1.22rem; line-height: 1.6; }
    .sb-ai::first-letter { font-size: 1.3em; color: var(--g1); }
    .sb-me { margin: 0; padding-inline-start: 14px; border-inline-start: 3px solid var(--g2); font-family: var(--display); font-size: 1.22rem; line-height: 1.6; color: var(--ink); }
    .sb-me.pending { opacity: .55; }
    .sb-margin { font-size: .92rem; } .sb-margin :is(.fx-card) { box-shadow: none; }
    .sb-ribbon { display: flex; flex-direction: column; align-items: center; gap: 8px; padding-top: 4px; }
    .sb-ribbon i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--g1); } .sb-ribbon i.used { background: var(--g1); }
    .sb-write { display: grid; gap: 8px; margin-top: 6px; }
    .sb-write textarea { width: 100%; min-height: 92px; resize: vertical; border: 0; border-bottom: 2px solid var(--g1); border-radius: 0; color: var(--ink);
      background: repeating-linear-gradient(transparent 0 31px, var(--rule) 31px 32px); line-height: 32px; font-family: var(--display); font-size: 1.15rem; padding: 0 4px; }
    .sb-write textarea:focus { outline: none; border-bottom-color: var(--vermilion); }
    .sb-actions { display: flex; justify-content: flex-end; gap: 8px; align-items: center; }
    .sb-end { text-align: center; font-family: var(--display); font-style: italic; font-size: 1.6rem; color: var(--g1); margin: 6px 0 0; }
    .sb-final { max-width: 640px; padding: 24px 26px; border-radius: 6px 16px 16px 6px; background: var(--paper-2); color: var(--ink); box-shadow: -5px 0 0 var(--g1); text-align: start; }
    .sb-final p { margin: 0; font-family: var(--display); font-size: 1.12rem; line-height: 1.7; }
    @media (max-width: 760px) {
      .sb-covers { grid-template-columns: minmax(0, 1fr); } .sb-cover { min-height: 0; flex-direction: row; align-items: center; gap: 12px; }
      .sb-book { padding: 20px 0 20px 18px; grid-template-columns: 1fr 22px; } .sb-page { padding-inline-end: 10px; }
      .sb-row { grid-template-columns: minmax(0, 1fr); gap: 8px; } .sb-ai, .sb-me { font-size: 1.08rem; }
    }
    @media (prefers-reduced-motion: reduce) { .sb-row { animation: none; } .sb-cover { transition: none; } }
  `],
  template: `
    @if (!id()) {
      <app-game-intro game="story" [customStart]="true" [busy]="busy()">
        <h2 class="eyebrow">{{ i18n.t('games.chooseStarter') }}</h2>
        <div class="sb-covers g-story">
          @for (s of starters; track s) {
            <button type="button" class="sb-cover" (click)="start(s)" [disabled]="busy()" dir="auto">
              <span aria-hidden="true">📖</span><strong>{{ starter(s) }}</strong>
            </button>
          }
        </div>
      </app-game-intro>
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-story gm-finish">
        <h1 class="gm-finish-title" dir="auto">{{ starter(chosen()) }}</h1>
        <app-game-end [result]="r" (replay)="reset()">
          <article class="sb-final"><p dir="auto">{{ fullStory() }}</p></article>
          @if (speech.canSpeak) {
            <button type="button" class="secondary" (click)="readAll()">@if (speech.preparingText() === fullStory()) { <app-voice-prep [size]="16" /> } @else { <app-icon [name]="speech.speakingText() === fullStory() ? 'stop' : 'volume'" [size]="16" /> } {{ i18n.t('games.listenStory') }}</button>
          }
        </app-game-end>
      </div>
    } @else {
      <header class="gbar g-story">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="book" [size]="18" /> {{ i18n.t('game.story.title') }}</span>
        <span class="gbar-stat">{{ done() ? i18n.t('sb.theEnd') : i18n.t('games.turnsLeft', { n: turnsLeft() }) }}</span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="sb-book g-story">
        <div class="sb-page">
          <h1 class="sb-title" dir="auto">{{ starter(chosen()) }}</h1>
          @for (l of lines(); track $index) {
            <div class="sb-row">
              @if (l.who === 'ai') {
                <p class="sb-ai" dir="auto">{{ l.text }}</p>
              } @else {
                <p class="sb-me" [class.pending]="l.pending" dir="auto">
                  @if (l.spoken) { <app-icon name="mic" [size]="14" /> }
                  @if (l.corrected) { <app-diff-text [text]="l.text" [other]="l.corrected" /> } @else { {{ l.text }} }
                </p>
                @if (!l.pending) {
                  <div class="sb-margin">
                    <app-correction [original]="l.text" [corrections]="l.corrections" [natural]="l.natural" [corrected]="l.corrected"
                                    [spoken]="!!l.spoken" [showOriginal]="false" />
                  </div>
                }
              }
            </div>
          }
          @if (busy()) { <p class="sb-ai"><app-writing [label]="i18n.t('game.story.loading')" /></p> }

          @if (done()) {
            <p class="sb-end">{{ i18n.t('sb.theEnd') }}</p>
            <div class="sb-actions"><button type="button" class="primary" (click)="finish()">{{ i18n.t('sb.closeBook') }}</button></div>
          } @else {
            <form class="sb-write" (ngSubmit)="send()">
              @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
              <textarea name="s" [(ngModel)]="text" maxlength="400" [placeholder]="i18n.t('games.storyPlaceholder')" [attr.aria-label]="i18n.t('games.storyPlaceholder')"
                        [disabled]="busy() || speech.transcribing()" (keydown.enter)="$event.preventDefault(); send()"></textarea>
              <div class="sb-actions">
                @if (speech.canListen) {
                  <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy() || speech.transcribing()"
                          [attr.aria-label]="micLabel()">
                    @if (speech.transcribing()) { <app-transcribing /> } @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" /> }
                  </button>
                }
                <button type="submit" class="primary" [disabled]="busy() || !text.trim()">✒️ {{ i18n.t('sb.write') }}</button>
              </div>
            </form>
          }
        </div>
        <div class="sb-ribbon" role="img" [attr.aria-label]="i18n.t('games.turnsLeft', { n: turnsLeft() })">
          @for (u of ribbon(); track $index) { <i [class.used]="u"></i> }
        </div>
      </div>
    }
  `,
})
export class GameStoryPage implements OnDestroy {
  private games = inject(GamesService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);
  i18n = inject(I18n);

  /** 3 débuts tirés au hasard parmi 9. */
  starters = this.pickStarters();
  id = signal<string | null>(null);
  chosen = signal(0);
  lines = signal<Line[]>([]);
  turns = signal(6);
  turnsLeft = signal(6);
  done = signal(false);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  /** Erreur sur la réponse envoyée (langue, crédits…), affichée au-dessus du champ. */
  answerError = signal<string | null>(null);
  text = '';
  /** Dictée utilisée pour la phrase en cours : le serveur sait alors qu'il corrige une transcription. */
  private spoken = false;

  ribbon = computed(() => Array.from({ length: this.turns() }, (_, i) => i < this.turns() - this.turnsLeft()));
  /** L'histoire dans sa version corrigée : la phrase de l'apprenant reste affichée telle quelle dans le livre. */
  fullStory = computed(() => this.lines().map(l => (l.who === 'me' ? l.natural || l.corrected || l.text : l.text)).join(' '));

  ngOnDestroy() { this.speech.stopListening(); this.speech.stopSpeaking(); }

  starter = (i: number) => this.i18n.t(`story.starter.${i}` as TextKey);

  async start(starter: number) {
    this.busy.set(true);
    this.error.set(null);
    this.chosen.set(starter);
    try {
      const r = await this.games.startStory(starter);
      this.turns.set(r.turns);
      this.turnsLeft.set(r.turns);
      this.lines.set([{ who: 'ai', text: r.opening, corrections: [], natural: null }]);
      this.id.set(r.id);
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.busy.set(false); }
  }

  async send() {
    const id = this.id();
    const text = this.text.trim();
    if (!id || !text || this.busy()) return;
    this.speech.stopListening();
    this.busy.set(true);
    this.answerError.set(null);
    const spoken = this.spoken;
    this.lines.update(ls => [...ls, { who: 'me', text, corrections: [], natural: null, spoken, pending: true }]);
    this.text = '';
    this.spoken = false;
    try {
      const r: StoryResult = await this.games.storyTurn(id, text, spoken);
      this.lines.update(ls => [
        ...ls.slice(0, -1),
        { who: 'me', text: r.original, corrections: r.corrections, natural: r.natural, corrected: r.corrected, spoken: r.spoken },
        { who: 'ai', text: r.next, corrections: [], natural: null },
      ]);
      this.turnsLeft.set(r.turnsLeft);
      this.done.set(r.done);
    } catch (e) {
      this.lines.update(ls => ls.slice(0, -1));
      this.text = text;
      this.spoken = spoken;
      this.answerError.set(answerError(e, this.i18n, this.auth.profile()?.targetLanguage));
    } finally { this.busy.set(false); }
  }

  async finish() {
    const id = this.id();
    if (!id) return;
    try { this.end.set(await this.games.finish('story', id, 0)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  reset() {
    this.speech.stopSpeaking();
    this.id.set(null); this.lines.set([]); this.done.set(false); this.end.set(null); this.spoken = false; this.answerError.set(null);
    this.starters = this.pickStarters();
  }

  readAll() {
    if (this.speech.speakingText() === this.fullStory()) { this.speech.stopSpeaking(); return; }
    this.speech.speak(this.fullStory(), this.auth.profile()?.targetLanguage ?? 'en', this.auth.profile()?.level);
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

  private pickStarters() {
    return Array.from({ length: STORY_STARTERS }, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, 3);
  }
}
