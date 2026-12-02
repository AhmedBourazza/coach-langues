import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { SpeechService } from '../core/speech.service';
import { MAX_BOX, VocabularyItem, VocabularyList, apiError } from '../core/models';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

type Mode = 'list' | 'review' | 'done';

/**
 * Vocabulaire relevé pendant les conversations, avec une révision en flashcards.
 * Un mot su revient de plus en plus tard ; un mot oublié revient dans la même révision.
 */
@Component({
  selector: 'app-vocabulary',
  imports: [FormsModule, RouterLink],
  template: `
    <header class="page-head">
      <div>
        <span class="eyebrow">{{ data() ? lang(data()!.language) : '' }}</span>
        <h1>{{ i18n.t('vocab.title') }} <em>{{ i18n.t('vocab.titleEm') }}</em></h1>
      </div>
      @if (mode() === 'list' && data(); as d) {
        <button class="primary" type="button" [disabled]="d.stats.due === 0 || loadingReview()" (click)="startReview()">
          {{ d.stats.due ? i18n.plural('vocab.review', d.stats.due) : i18n.t('vocab.nothingDue') }}
        </button>
      }
    </header>

    @if (error()) { <p class="error">{{ error() }}</p> }

    @switch (mode()) {
      @case ('review') {
        @if (current(); as w) {
          <div class="review-deck">
            <p class="eyebrow">{{ i18n.t('vocab.card', { pos: position(), total: total() }) }}</p>
            <div class="progress"><span [style.width.%]="(position() - 1) / total() * 100"></span></div>

            <div class="flashcard">
              <p class="term">
                {{ w.term }}
                @if (speech.canSpeak) {
                  <button type="button" class="speak" (click)="say(w.term)" [attr.aria-label]="i18n.t('vocab.listen', { term: w.term })">🔊</button>
                }
              </p>
              @if (w.example) { <p class="example">« {{ w.example }} »</p> }
              @if (revealed()) {
                <p class="translation" dir="auto">{{ w.translation }}</p>
              }
            </div>

            @if (!revealed()) {
              <button class="primary wide" type="button" (click)="revealed.set(true)">{{ i18n.t('vocab.flip') }}</button>
            } @else {
              <div class="answer">
                <button class="secondary" type="button" [disabled]="answering()" (click)="answer(false)">{{ i18n.t('vocab.didntKnow') }}</button>
                <button class="primary" type="button" [disabled]="answering()" (click)="answer(true)">{{ i18n.t('vocab.knew') }}</button>
              </div>
            }
            <button class="link" type="button" (click)="stopReview()">{{ i18n.t('vocab.stop') }}</button>
          </div>
        }
      }

      @case ('done') {
        <div class="curtain">
          <h2>{{ i18n.t('vocab.done') }}</h2>
          <p class="muted">{{ i18n.t('vocab.doneStat', { known: knownCount(), total: reviewedCount() }) }}</p>
          <p><button class="primary" type="button" (click)="backToList()">{{ i18n.t('vocab.back') }}</button></p>
        </div>
      }

      @default {
        @if (data(); as d) {
          <div class="tally">
            <div><strong>{{ d.stats.total }}</strong><span class="eyebrow">{{ i18n.t('vocab.words') }}</span></div>
            <div><strong>{{ d.stats.due }}</strong><span class="eyebrow">{{ i18n.t('vocab.due') }}</span></div>
            <div><strong>{{ d.stats.mastered }}</strong><span class="eyebrow">{{ i18n.t('vocab.mastered') }}</span></div>
          </div>

          @if (d.items.length) {
            <input class="search" type="search" name="q" [(ngModel)]="query" [placeholder]="i18n.t('vocab.search')" [attr.aria-label]="i18n.t('vocab.searchAria')" />
            <ul class="vocab-list">
              @for (w of filtered(); track w.id) {
                <li class="index-card">
                  <div>
                    <span class="term">{{ w.term }}</span>
                    @if (speech.canSpeak) {
                      <button type="button" class="speak" (click)="say(w.term)" [attr.aria-label]="i18n.t('vocab.listen', { term: w.term })">🔊</button>
                    }
                  </div>
                  <div class="translation" dir="auto">{{ w.translation }}</div>
                  @if (w.example) { <p class="example">{{ w.example }}</p> }
                  <div class="card-foot">
                    <span class="dots" [title]="i18n.t('vocab.memory', { box: w.box, max: maxBox })">
                      @for (i of boxes; track i) { <span class="dot" [class.on]="i <= w.box"></span> }
                    </span>
                    @if (w.due) { <span class="badge">{{ i18n.t('vocab.dueBadge') }}</span> }
                    <button class="link danger small" type="button" (click)="remove(w)" [attr.aria-label]="i18n.t('vocab.removeAria', { term: w.term })">{{ i18n.t('vocab.remove') }}</button>
                  </div>
                </li>
              } @empty {
                <p class="muted">{{ i18n.t('vocab.noMatch', { q: query }) }}</p>
              }
            </ul>
          } @else {
            <div class="curtain">
              <h2>{{ i18n.t('vocab.emptyTitle') }}</h2>
              <p class="muted">{{ i18n.t('vocab.emptySub') }}</p>
              <p><a class="primary" routerLink="/scenes">{{ i18n.t('vocab.emptyCta') }}</a></p>
            </div>
          }
        } @else if (!error()) {
          <div aria-busy="true">
            <div class="sk-grid-3"><div class="skeleton sk-tile"></div><div class="skeleton sk-tile"></div><div class="skeleton sk-tile"></div></div>
            <div class="skeleton sk-line w-90" style="height:42px"></div>
            <div class="sk-grid-3"><div class="skeleton sk-tile"></div><div class="skeleton sk-tile"></div><div class="skeleton sk-tile"></div></div>
          </div>
        }
      }
    }
`,
})
export class VocabularyPage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);

  i18n = inject(I18n);
  lang = (code: string) => this.i18n.t(`language.${code}` as TextKey);
  maxBox = MAX_BOX;
  boxes = Array.from({ length: MAX_BOX }, (_, i) => i + 1);

  data = signal<VocabularyList | null>(null);
  error = signal<string | null>(null);
  query = '';

  mode = signal<Mode>('list');
  queue = signal<VocabularyItem[]>([]);
  total = signal(0);
  position = signal(1);
  revealed = signal(false);
  answering = signal(false);
  loadingReview = signal(false);
  knownCount = signal(0);
  reviewedCount = signal(0);
  current = computed(() => this.queue()[0] ?? null);
  private missed = new Set<string>();

  filtered() {
    const q = this.query.trim().toLowerCase();
    const items = this.data()?.items ?? [];
    return q ? items.filter(w => w.term.toLowerCase().includes(q) || w.translation.toLowerCase().includes(q)) : items;
  }

  async ngOnInit() {
    await this.load();
  }

  ngOnDestroy() {
    this.speech.stopSpeaking();
  }

  /** Prononce un mot dans la langue apprise. */
  say(term: string) {
    const language = this.data()?.language ?? this.auth.profile()?.targetLanguage ?? 'en';
    this.speech.speak(term, language, this.auth.profile()?.level);
  }

  async startReview() {
    this.loadingReview.set(true);
    this.error.set(null);
    try {
      const due = await this.api.dueVocabulary();
      if (!due.length) return;
      this.queue.set(due);
      this.total.set(due.length);
      this.position.set(1);
      this.knownCount.set(0);
      this.reviewedCount.set(due.length);
      this.missed.clear();
      this.revealed.set(false);
      this.mode.set('review');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loadingReview.set(false);
    }
  }

  async answer(known: boolean) {
    const w = this.current();
    if (!w) return;
    this.answering.set(true);
    try {
      // Un mot raté une fois dans la révision ne remonte pas de boîte : il est juste revu à la fin.
      const alreadyMissed = this.missed.has(w.id);
      if (!alreadyMissed) await this.api.reviewWord(w.id, known);
      if (known && !alreadyMissed) this.knownCount.update(n => n + 1);

      if (known) {
        this.queue.update(q => q.slice(1));
        this.position.update(p => p + 1);
      } else {
        this.missed.add(w.id);
        this.queue.update(q => [...q.slice(1), w]); // le revoir en fin de révision
      }
      this.revealed.set(false);
      if (!this.queue().length) {
        this.mode.set('done');
        await this.load();
      }
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.answering.set(false);
    }
  }

  async stopReview() {
    this.mode.set('list');
    await this.load();
  }

  async backToList() {
    this.mode.set('list');
  }

  async remove(w: VocabularyItem) {
    if (!confirm(this.i18n.t('vocab.confirmRemove', { term: w.term }))) return;
    try {
      await this.api.deleteWord(w.id);
      await this.load();
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  private async load() {
    try {
      this.data.set(await this.api.vocabulary());
    } catch (e) {
      this.error.set(apiError(e, this.i18n.t('vocab.loadError')));
    }
  }
}
