import { Component, computed, inject, input, output } from '@angular/core';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { ToeicAudio } from './toeic-audio';
import {
  AnswerView, ExamPassage, ItemView, QuestionReveal, QuestionView, answerKey, blanks, chatLine, letter, partName, skillName, tk, voiceInfo,
} from './toeic';

/**
 * Un ensemble de questions du TOEIC (photo, question entendue, conversation, phrase, texte à compléter, documents),
 * ses options et, une fois la réponse donnée (ou après la remise), la correction : bonne réponse, explication, pourquoi
 * chaque autre option est fausse, conseil, notion, et la transcription de ce qui a été dit.
 *
 * reveal = « answered » : correction des questions répondues (séance formative) ; « all » : tout est corrigé (exemple
 * guidé d'une leçon, correction d'une séance remise) ; « none » : rien (évaluation en cours).
 */
@Component({
  selector: 'app-toeic-item',
  imports: [IconComponent],
  template: `
    @let it = item();
    <article class="tx-item" [class.tx-reading]="it.part >= 5" [attr.aria-labelledby]="'tx-h-' + it.id">
      <header class="tx-item-head">
        <h2 class="tx-item-title" [id]="'tx-h-' + it.id">
          <span class="tx-part-chip">Part {{ it.part }}</span> {{ i18n.t(partName(it.part)) }}
          @if (it.questions.length > 1) { <span class="muted">· {{ i18n.t('toeic.item.questionsRange', { from: number(), to: number() + it.questions.length - 1 }) }}</span> }
        </h2>
        <span class="tx-item-tags">
          @for (a of accents(); track a) { <span class="tx-accent" [title]="i18n.t(tk('toeic.accent.' + a))">{{ i18n.t(tk('toeic.accentShort.' + a)) }}</span> }
          @if (it.generated) { <span class="tx-gen" [title]="i18n.t('toeic.item.generatedTitle')"><app-icon name="sparkles" [size]="14" /> {{ i18n.t('toeic.item.generated') }}</span> }
        </span>
      </header>

      @if (audio() === 'free' && it.segments.length) {
        <div class="tx-player">
          <button type="button" class="tx-play" (click)="togglePlay()" [attr.aria-label]="playing() ? i18n.t('toeic.audio.stop') : i18n.t('toeic.audio.play')">
            <app-icon [name]="playing() ? 'stop' : 'volume'" [size]="20" />
            <span>{{ playing() ? i18n.t('toeic.audio.stop') : player.state() === 'loading' && current() ? i18n.t('toeic.audio.loading') : i18n.t('toeic.audio.play') }}</span>
          </button>
          @if (player.state() === 'error' && player.failure()?.itemId === it.id) {
            <span class="error small" role="alert">{{ i18n.t(player.failure()!.reason === 'voice' ? 'toeic.audio.noVoice' : 'toeic.audio.error') }}</span>
          }
          @else { <span class="muted small">{{ i18n.t(it.part <= 2 ? 'toeic.audio.hintShort' : 'toeic.audio.hintLong') }}</span> }
        </div>
      }

      @if (it.photo) {
        <figure class="tx-photo">
          <img [src]="'/images/' + it.photo + '-640.webp'" [srcset]="'/images/' + it.photo + '-320.webp 320w, /images/' + it.photo + '-640.webp 640w'"
               sizes="(max-width: 700px) 92vw, 520px" width="640" height="427" [alt]="i18n.t('toeic.item.photoAlt', { n: number() })" />
        </figure>
      }
      @if (it.part === 2 && !transcript()) { <p class="tx-heard muted">{{ i18n.t('toeic.item.part2Hint') }}</p> }

      @if (it.graphic; as g) {
        <figure class="tx-graphic">
          <figcaption>{{ g.title }}</figcaption>
          <div class="tx-table-wrap">
            <table>
              <thead><tr>@for (h of g.rows[0]; track $index) { <th scope="col">{{ h }}</th> }</tr></thead>
              <tbody>@for (r of g.rows.slice(1); track $index) { <tr>@for (c of r; track $index) { <td>{{ c }}</td> }</tr> }</tbody>
            </table>
          </div>
        </figure>
      }

      @if (it.text && it.part === 5) {
        <p class="tx-sentence">@for (piece of textPieces(); track $index) {@if (piece.blank === null) {{{ piece.text }}} @else {<mark class="tx-blank" [class.filled]="filled(piece.blank)">{{ filled(piece.blank) || '_______' }}</mark>}}</p>
      }
      @if (it.text && it.part === 6) {
        <div class="tx-doc tx-p6">@for (piece of textPieces(); track $index) {@if (piece.blank === null) {{{ piece.text }}} @else {<mark class="tx-blank" [class.filled]="filled(piece.blank)"><b>{{ number() + piece.blank - 1 - firstIndex() }}</b> {{ filled(piece.blank) || '_______' }}</mark>}}</div>
      }

      @if (it.passages?.length) {
        <div class="tx-passages" [class.multi]="it.passages!.length > 1">
          @for (p of it.passages; track $index) {
            <section class="tx-doc" [attr.data-kind]="p.kind" [attr.aria-label]="i18n.t(tk('toeic.doc.' + p.kind)) + (p.title ? ' — ' + p.title : '')">
              <p class="tx-doc-kind">{{ i18n.t(tk('toeic.doc.' + p.kind)) }}@if (it.passages!.length > 1) { · {{ $index + 1 }}/{{ it.passages!.length }}}</p>
              @if (p.title) { <h3 class="tx-doc-title">{{ p.title }}</h3> }
              @if (chat(p); as lines) {
                <ol class="tx-chat">
                  @for (l of lines; track $index) { <li><span class="who">{{ l.who }}@if (l.time) { <time>{{ l.time }}</time> }</span><span class="bubble">{{ l.text }}</span></li> }
                </ol>
              } @else { <div class="tx-doc-body">{{ p.body }}</div> }
            </section>
          }
        </div>
      }

      <div class="tx-questions">
        @for (q of it.questions; track q.index; let qi = $index) {
          @let rev = revealFor(q);
          @let chosen = choice(q);
          <section class="tx-q" [class.answered]="chosen !== null" [attr.aria-labelledby]="'tx-q-' + it.id + '-' + q.index">
            <div class="tx-q-head">
              <h3 class="tx-q-title" [id]="'tx-q-' + it.id + '-' + q.index">
                <span class="tx-num">{{ number() + qi }}</span>
                <span>{{ prompt(q) }}</span>
              </h3>
              @if (flaggable()) {
                <button type="button" class="tx-flag" [class.on]="flagged(q)" [attr.aria-pressed]="flagged(q)" (click)="flag.emit({ question: q.index, flagged: !flagged(q) })">
                  <app-icon name="flag" [size]="16" /> <span>{{ flagged(q) ? i18n.t('toeic.item.flagged') : i18n.t('toeic.item.flag') }}</span>
                </button>
              }
            </div>
            <div class="tx-options" role="radiogroup" [attr.aria-labelledby]="'tx-q-' + it.id + '-' + q.index" [class.letters-only]="!optionText(q, 0)">
              @for (i of range(q.optionCount); track i) {
                <button type="button" role="radio" class="tx-option" [attr.aria-checked]="chosen === i"
                        [class.chosen]="chosen === i" [class.correct]="rev && rev.answer === i" [class.wrong]="rev && chosen === i && rev.answer !== i"
                        [disabled]="!interactive() || locked(q)" (click)="pick(q, i)">
                  <span class="tx-letter" aria-hidden="true">{{ letter(i) }}</span>
                  <span class="tx-option-text">
                    @if (optionText(q, i); as t) { {{ t }} } @else { <span class="sr-only">{{ i18n.t('toeic.item.option', { l: letter(i) }) }}</span> }
                    @if (rev && rev.answer !== i && rev.why?.[i]; as why) { <small class="tx-why">{{ why }}</small> }
                  </span>
                  @if (rev && rev.answer === i) { <app-icon class="tx-mark" name="check" [size]="18" /> }
                  @else if (rev && chosen === i) { <app-icon class="tx-mark" name="x" [size]="18" /> }
                </button>
              }
            </div>
            @if (rev) {
              <div class="tx-feedback" [class.good]="chosen === rev.answer" role="status">
                <p class="tx-verdict">
                  @if (chosen === null) { {{ i18n.t(guided() ? 'toeic.item.answerIs' : 'toeic.item.noAnswer', { l: letter(rev.answer) }) }} }
                  @else if (chosen === rev.answer) { {{ i18n.t('toeic.item.right') }} }
                  @else { {{ i18n.t('toeic.item.wrong', { l: letter(rev.answer) }) }} }
                  <span class="tx-skill-chip">{{ i18n.t(skillName(rev.skill)) }}</span>
                </p>
                <p class="tx-explain">{{ rev.explanation }}</p>
                @if (rev.tip) { <p class="tx-tip"><strong>{{ i18n.t('toeic.item.tip') }}</strong> {{ rev.tip }}</p> }
              </div>
            }
          </section>
        }
      </div>

      @if (transcript(); as lines) {
        <details class="tx-transcript" [open]="openTranscript()">
          <summary>{{ i18n.t('toeic.item.transcript') }}</summary>
          <ol>
            @for (l of lines; track $index) {
              <li><span class="tx-voice">{{ i18n.t(tk('toeic.accentShort.' + voice(l.voice).accent)) }} · {{ i18n.t(voice(l.voice).female ? 'toeic.voice.w' : 'toeic.voice.m') }}</span> <span lang="en">{{ l.text }}</span></li>
            }
          </ol>
          @if (audio() === 'free') { <p class="muted small">{{ i18n.t('toeic.item.transcriptReplay') }}</p> }
        </details>
      }
    </article>
  `,
})
export class ToeicItemComponent {
  item = input.required<ItemView>();
  answers = input<Record<string, AnswerView>>({});
  /** Numéro de la première question de l'ensemble (feuille de réponses). */
  number = input(1);
  interactive = input(true);
  /** Exemple guidé d'une leçon : rien à répondre, la correction est montrée d'emblée. */
  guided = input(false);
  reveal = input<'none' | 'answered' | 'all'>('none');
  flaggable = input(false);
  audio = input<'free' | 'none'>('free');
  openTranscript = input(true);
  choose = output<{ question: number; choice: number }>();
  flag = output<{ question: number; flagged: boolean }>();

  i18n = inject(I18n);
  player = inject(ToeicAudio);
  protected readonly tk = tk;
  protected readonly letter = letter;
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly voice = voiceInfo;

  textPieces = computed(() => blanks(this.item().text ?? ''));
  firstIndex = computed(() => Math.min(...this.item().questions.map(q => q.index)));
  accents = computed(() => [...new Set(this.item().segments.map(s => voiceInfo(s).accent))]);
  current = computed(() => this.player.current()?.itemId === this.item().id);
  playing = computed(() => this.current() && this.player.state() === 'playing');

  transcript = computed(() => {
    if (this.reveal() === 'all') return this.item().reveal?.transcript ?? null;
    if (this.reveal() === 'none') return null;
    const it = this.item();
    return it.questions.map(q => this.answers()[answerKey(it.id, q.index)]?.transcript).find(t => !!t) ?? null;
  });

  range = (n: number) => Array.from({ length: n }, (_, i) => i);

  revealFor(q: QuestionView): QuestionReveal | null {
    if (this.reveal() === 'all') return this.item().reveal?.questions.find(r => r.index === q.index) ?? null;
    if (this.reveal() === 'answered') return this.answers()[answerKey(this.item().id, q.index)]?.reveal ?? null;
    return null;
  }

  choice(q: QuestionView): number | null {
    return this.answers()[answerKey(this.item().id, q.index)]?.choice ?? null;
  }

  flagged(q: QuestionView): boolean {
    return this.answers()[answerKey(this.item().id, q.index)]?.flagged ?? false;
  }

  /** Une question corrigée ne se change plus (séance formative). */
  locked(q: QuestionView): boolean {
    return this.reveal() !== 'none' && !!this.revealFor(q);
  }

  optionText(q: QuestionView, i: number): string {
    return q.options?.[i] ?? this.revealFor(q)?.options[i] ?? '';
  }

  prompt(q: QuestionView): string {
    if (q.prompt) return q.prompt;
    const part = this.item().part;
    if (part === 1) return this.i18n.t('toeic.item.prompt1');
    if (part === 2) return this.i18n.t('toeic.item.prompt2');
    if (part === 6) return this.i18n.t('toeic.item.prompt6', { n: this.number() + this.item().questions.indexOf(q) });
    return this.i18n.t('toeic.item.prompt5');
  }

  /** Texte choisi pour un blanc (Part 5 : blanc 0 ; Part 6 : blancs 1 à 4 = questions 0 à 3). */
  filled(blank: number): string {
    const it = this.item();
    const index = it.part === 5 ? it.questions[0]?.index ?? 0 : blank - 1;
    const q = it.questions.find(x => x.index === index);
    if (!q) return '';
    const c = this.choice(q);
    return c === null ? '' : this.optionText(q, c);
  }

  chat(p: ExamPassage) {
    if (p.kind !== 'chat' && p.kind !== 'text-message') return null;
    const lines = p.body.split('\n').filter(l => l.trim()).map(chatLine);
    return lines.every(l => l) ? (lines as NonNullable<ReturnType<typeof chatLine>>[]) : null;
  }

  pick(q: QuestionView, i: number) {
    if (!this.interactive() || this.locked(q)) return;
    this.choose.emit({ question: q.index, choice: i });
  }

  togglePlay() {
    if (this.playing() || (this.current() && this.player.state() === 'loading')) this.player.stop();
    else this.player.play(this.item());
  }
}
