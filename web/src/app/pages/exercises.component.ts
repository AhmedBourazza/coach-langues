import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { Exercise, correctAnswer, isCorrect } from '../core/path';
import { SpeechService } from '../core/speech.service';

/**
 * Lecteur d'exercices, une question à la fois.
 * - « practice » : correction immédiate (réponse + explication), score à la fin.
 * - « quiz » : pas de correction pendant le test ; les réponses sont envoyées au serveur à la fin.
 */
@Component({
  selector: 'app-exercises',
  imports: [FormsModule, IconComponent],
  template: `
    @if (current(); as e) {
      <div class="ex">
        <div class="ex-top">
          <span class="eyebrow">{{ i18n.t(mode() === 'quiz' ? 'unit.question' : 'unit.exercise', { pos: index() + 1, total: items().length }) }}</span>
          <div class="progress"><span [style.width.%]="index() / items().length * 100"></span></div>
        </div>

        <p class="ex-prompt" dir="auto">{{ e.prompt }}</p>

        @switch (e.type) {
          @case ('choice') {
            @if (e.sentence) { <p class="ex-sentence" dir="auto">{{ e.sentence }}</p> }
            <div class="ex-options">
              @for (o of e.options; track $index) {
                <button type="button" class="ex-option" [class.picked]="answer() === '' + $index"
                        [class.good]="checked() && $index === e.answerIndex" [class.bad]="checked() && answer() === '' + $index && $index !== e.answerIndex"
                        [disabled]="checked()" (click)="answer.set('' + $index)" dir="auto">{{ o }}</button>
              }
            </div>
          }
          @case ('gap') {
            <p class="ex-sentence gap" dir="auto">
              {{ before(e) }}<input class="ex-gap" name="gap" [ngModel]="answer() ?? ''" (ngModelChange)="answer.set($event)"
                     [disabled]="checked()" autocomplete="off" (keydown.enter)="submit()" [attr.aria-label]="i18n.t('unit.yourAnswer')" />{{ after(e) }}
            </p>
          }
          @case ('order') {
            <div class="ex-built" [class.empty]="!picked().length" aria-live="polite">
              @for (w of picked(); track $index) {
                <button type="button" class="ex-chip" [disabled]="checked()" (click)="unpick($index)">{{ w.text }}</button>
              } @empty { <span class="muted small">{{ i18n.t('unit.tapWords') }}</span> }
            </div>
            <div class="ex-bank">
              @for (w of bank(); track w.id) {
                <button type="button" class="ex-chip" [class.used]="w.used" [disabled]="w.used || checked()" (click)="pick(w.id)">{{ w.text }}</button>
              }
            </div>
          }
          @case ('translate') {
            <p class="ex-sentence" dir="auto">{{ e.sentence }}</p>
            <input class="ex-input" name="tr" [ngModel]="answer() ?? ''" (ngModelChange)="answer.set($event)" [disabled]="checked()"
                   autocomplete="off" (keydown.enter)="submit()" [placeholder]="i18n.t('unit.yourAnswer')" dir="auto" />
          }
          @case ('listen') {
            <button type="button" class="ex-play" (click)="play(e)"><app-icon name="volume" [size]="22" /> {{ i18n.t('unit.listenPlay') }}</button>
            <input class="ex-input" name="li" [ngModel]="answer() ?? ''" (ngModelChange)="answer.set($event)" [disabled]="checked()"
                   autocomplete="off" (keydown.enter)="submit()" [placeholder]="i18n.t('unit.yourAnswer')" />
          }
        }

        @if (checked()) {
          <div class="ex-feedback" [class.good]="lastCorrect()" role="status">
            <strong>{{ lastCorrect() ? i18n.t('unit.correct') : i18n.t('unit.wrong') }}</strong>
            @if (!lastCorrect()) { <span dir="auto">{{ i18n.t('unit.answer', { answer: correctAnswer(e) }) }}</span> }
            @if (e.explanation) { <span class="muted" dir="auto">{{ e.explanation }}</span> }
          </div>
        }

        <div class="ex-actions">
          @if (mode() === 'practice' && !checked()) {
            <button type="button" class="primary" [disabled]="!hasAnswer()" (click)="submit()">{{ i18n.t('unit.check') }}</button>
          } @else {
            <button type="button" class="primary" [disabled]="mode() === 'quiz' && !hasAnswer()" (click)="next()">
              {{ isLast() && mode() === 'quiz' ? i18n.t('unit.submit') : i18n.t('unit.next') }}
            </button>
          }
        </div>
      </div>
    }
  `,
})
export class ExercisesComponent {
  i18n = inject(I18n);
  private speech = inject(SpeechService);
  private auth = inject(AuthService);

  items = input.required<Exercise[]>();
  mode = input<'practice' | 'quiz'>('practice');
  language = input('en');
  /** Practice : score en %. Quiz : réponses données (dans l'ordre des questions). */
  finished = output<{ score: number; answers: (string | null)[] }>();

  index = signal(0);
  answer = signal<string | null>(null);
  checked = signal(false);
  lastCorrect = signal(false);
  private answers: (string | null)[] = [];
  private good = 0;

  // Remise en ordre des mots
  bank = signal<{ id: number; text: string; used: boolean }[]>([]);
  picked = signal<{ id: number; text: string }[]>([]);

  current = computed(() => this.items()[this.index()] ?? null);
  isLast = computed(() => this.index() === this.items().length - 1);
  correctAnswer = correctAnswer;

  constructor() {
    queueMicrotask(() => this.prepare());
  }

  hasAnswer() {
    const e = this.current();
    if (e?.type === 'order') return this.picked().length > 0;
    return (this.answer() ?? '').trim().length > 0;
  }

  before = (e: Exercise) => (e.sentence ?? '').split('___')[0];
  after = (e: Exercise) => (e.sentence ?? '').split('___')[1] ?? '';

  pick(id: number) {
    const w = this.bank().find(x => x.id === id);
    if (!w) return;
    this.bank.update(b => b.map(x => (x.id === id ? { ...x, used: true } : x)));
    this.picked.update(p => [...p, { id, text: w.text }]);
  }

  unpick(i: number) {
    const w = this.picked()[i];
    this.picked.update(p => p.filter((_, j) => j !== i));
    this.bank.update(b => b.map(x => (x.id === w.id ? { ...x, used: false } : x)));
  }

  play(e: Exercise) {
    const text = e.answers?.[0];
    if (text) this.speech.speak(text, this.language(), this.auth.profile()?.level);
  }

  /** Practice : vérifie et montre la correction. */
  submit() {
    if (this.mode() !== 'practice' || this.checked() || !this.hasAnswer()) return;
    const e = this.current()!;
    const given = this.given();
    const ok = isCorrect(e, given);
    this.answers.push(given);
    if (ok) this.good++;
    this.lastCorrect.set(ok);
    this.checked.set(true);
  }

  next() {
    if (this.mode() === 'quiz') {
      if (!this.hasAnswer()) return;
      this.answers.push(this.given());
    }
    if (this.isLast()) {
      const score = this.mode() === 'practice' ? Math.round((this.good / this.items().length) * 100) : 0;
      this.finished.emit({ score, answers: this.answers });
      return;
    }
    this.index.update(i => i + 1);
    this.prepare();
  }

  private given(): string {
    return this.current()?.type === 'order' ? this.picked().map(w => w.text).join(' ') : (this.answer() ?? '');
  }

  private prepare() {
    this.answer.set(null);
    this.checked.set(false);
    this.picked.set([]);
    const e = this.current();
    this.bank.set(e?.type === 'order' ? (e.words ?? []).map((text, id) => ({ id, text, used: false })) : []);
    if (e?.type === 'listen') setTimeout(() => this.play(e), 300);
  }
}
