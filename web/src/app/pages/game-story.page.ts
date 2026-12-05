import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { FinishResult, GamesService, STORY_STARTERS, StoryResult, answerError } from '../core/games';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { Correction, apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { CorrectionComponent } from '../core/correction.component';
import { GameEndComponent } from './game-end.component';

/** text : phrase exacte de l'apprenant (ou de l'IA) ; la version corrigée reste à part. */
interface Line {
  who: 'me' | 'ai'; text: string; corrections: Correction[]; natural: string | null;
  corrected?: string | null; spoken?: boolean; pending?: boolean;
}

/** Histoire à deux voix : une phrase chacun, 6 tours ; chaque phrase est corrigée et l'IA continue l'histoire. */
@Component({
  selector: 'app-game-story',
  imports: [FormsModule, RouterLink, IconComponent, CorrectionComponent, GameEndComponent],
  template: `
    <div class="gm-play">
      <a routerLink="/jeux" class="back-link">{{ i18n.t('games.back') }}</a>
      <h1 class="gm-title"><app-icon name="book" [size]="26" /> {{ i18n.t('games.story') }}</h1>
      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (!id() && !busy()) {
        <p class="muted">{{ i18n.t('games.chooseStarter') }}</p>
        <div class="gm-starters">
          @for (s of starters; track s) {
            <button type="button" class="gm-starter" (click)="start(s)" dir="auto">📖 {{ starter(s) }}</button>
          }
        </div>
      } @else if (!id()) {
        <div class="un-loading" aria-busy="true"><span class="spinner"></span><p class="muted">{{ i18n.t('games.preparing') }}</p></div>
      } @else {
        <div class="gm-progress">
          <span class="eyebrow" dir="auto">{{ starter(chosen()) }}</span>
          @if (!done()) { <span class="gm-points">{{ i18n.t('games.turnsLeft', { n: turnsLeft() }) }}</span> }
        </div>

        <article class="gm-story">
          @for (l of lines(); track $index) {
            @if (l.who === 'ai') {
              <p class="gm-line ai" dir="auto">{{ l.text }}</p>
            } @else {
              <div class="gm-line me">
                <app-correction [original]="l.text" [corrections]="l.corrections" [natural]="l.natural" [corrected]="l.corrected"
                                [spoken]="!!l.spoken" [showPerfect]="!l.pending" />
              </div>
            }
          }
          @if (busy()) { <p class="gm-line ai"><span class="typing"><i></i><i></i><i></i></span></p> }
        </article>

        @if (end(); as r) {
          <app-game-end [result]="r" (replay)="reset()">
            @if (speech.canSpeak) { <button type="button" class="secondary" (click)="readAll()">🔊 {{ i18n.t('games.listenStory') }}</button> }
          </app-game-end>
        } @else if (done()) {
          <div class="ex-actions"><button type="button" class="primary" (click)="finish()">{{ i18n.t('games.seeScore') }}</button></div>
        } @else {
          <form class="gm-answer" (ngSubmit)="send()">
            @if (answerError()) { <p class="error gm-answer-error" role="alert" dir="auto">{{ answerError() }}</p> }
            <textarea name="s" [(ngModel)]="text" rows="2" maxlength="400" [placeholder]="i18n.t('games.storyPlaceholder')"
                      [disabled]="busy()" (keydown.enter)="$event.preventDefault(); send()"></textarea>
            <div class="row-actions">
              @if (speech.canListen) {
                <button type="button" class="sc-round" [class.rec]="speech.listening()" (click)="mic()" [disabled]="busy()"
                        [attr.aria-label]="i18n.t('scene.speak')"><app-icon [name]="speech.listening() ? 'stop' : 'mic'" /></button>
              }
              <button type="submit" class="primary" [disabled]="busy() || !text.trim()">{{ i18n.t('games.send') }}</button>
            </div>
          </form>
        }
      }
    </div>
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
  turnsLeft = signal(6);
  done = signal(false);
  end = signal<FinishResult | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  /** Erreur sur la réponse envoyée (langue, crédits…), affichée au-dessus du champ. */
  answerError = signal<string | null>(null);
  text = '';

  ngOnDestroy() { this.speech.stopListening(); this.speech.stopSpeaking(); }

  starter = (i: number) => this.i18n.t(`story.starter.${i}` as TextKey);

  /** Dictée utilisée pour la phrase en cours : le serveur sait alors qu'il corrige une transcription. */
  private spoken = false;

  async start(starter: number) {
    this.busy.set(true);
    this.error.set(null);
    this.chosen.set(starter);
    try {
      const r = await this.games.startStory(starter);
      this.id.set(r.id);
      this.turnsLeft.set(r.turns);
      this.lines.set([{ who: 'ai', text: r.opening, corrections: [], natural: null }]);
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
    this.id.set(null); this.lines.set([]); this.done.set(false); this.end.set(null); this.spoken = false;
    this.starters = this.pickStarters();
  }

  readAll() {
    // L'histoire est relue dans sa version corrigée ; la phrase de l'apprenant reste affichée telle quelle.
    const story = this.lines().map(l => (l.who === 'me' ? l.natural || l.corrected || l.text : l.text)).join(' ');
    this.speech.speak(story, this.auth.profile()?.targetLanguage ?? 'en', this.auth.profile()?.level);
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
