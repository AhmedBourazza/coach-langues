import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { SpeechService } from '../core/speech.service';
import { MAX_BOX, VocabularyItem, VocabularyList, apiError } from '../core/models';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { BusyIconComponent, VoicePrepComponent } from '../core/wait-icons.component';
import { sceneImage, sceneSrcset, sceneText } from '../core/scenes';
import { TextKey } from '../core/i18n/en';

type Mode = 'list' | 'review' | 'done';
type Tab = 'all' | 'due' | 'mastered';

/**
 * Vocabulaire relevé pendant les conversations, avec une révision en flashcards.
 * Un mot su revient de plus en plus tard ; un mot oublié revient dans la même révision.
 */
@Component({
  selector: 'app-vocabulary',
  imports: [FormsModule, RouterLink, IconComponent, VoicePrepComponent, BusyIconComponent],
  template: `
    <div class="nb">
      <header class="nb-head">
        <div>
          <h1>{{ i18n.t('vocab.title') }} <em>{{ i18n.t('vocab.titleEm') }}</em></h1>
          <p class="page-sub">{{ i18n.t('vocab.sub') }}</p>
        </div>
      </header>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @switch (mode()) {
        @case ('review') {
          @if (current(); as w) {
            <div class="nb-review">
              <div class="nb-review-top">
                <span>{{ i18n.t('vocab.card', { pos: position(), total: total() }) }}</span>
                <button class="nb-close" type="button" (click)="stopReview()" [attr.aria-label]="i18n.t('vocab.stop')"><app-icon name="x" /></button>
              </div>
              <div class="progress"><span [style.width.%]="(position() - 1) / total() * 100"></span></div>

              <div class="nb-flash" [class.flipped]="revealed()">
                <p class="term">{{ w.term }}</p>
                @if (speech.canSpeak) {
                  <button type="button" class="nb-icon-btn" (click)="say(w.term)" [attr.aria-label]="i18n.t('vocab.listen', { term: w.term })">@if (speech.preparingText() === w.term) { <app-voice-prep /> } @else { <app-icon [name]="speech.speakingText() === w.term ? 'stop' : 'volume'" /> }</button>
                }
                @if (w.example) { <p class="example">« {{ w.example }} »</p> }
                @if (revealed()) { <p class="translation" dir="auto">{{ w.translation }}</p> }
              </div>

              @if (!revealed()) {
                <button class="primary nb-wide" type="button" (click)="revealed.set(true)">{{ i18n.t('vocab.flip') }}</button>
              } @else {
                <div class="nb-answer">
                  <button class="nb-no" type="button" [disabled]="answering()" (click)="answer(false)"><app-icon name="x" /> {{ i18n.t('vocab.didntKnow') }}</button>
                  <button class="nb-yes" type="button" [disabled]="answering()" (click)="answer(true)"><app-icon name="check" /> {{ i18n.t('vocab.knew') }}</button>
                </div>
              }
            </div>
          }
        }

        @case ('done') {
          <div class="nb-empty">
            <span class="nb-empty-icon"><app-icon name="trophy" [size]="40" /></span>
            <h2>{{ i18n.t('vocab.done') }}</h2>
            <p class="muted">{{ i18n.t('vocab.doneStat', { known: knownCount(), total: reviewedCount() }) }}</p>
            <button class="primary" type="button" (click)="backToList()">{{ i18n.t('vocab.back') }}</button>
          </div>
        }

        @default {
          @if (data(); as d) {
            @if (d.items.length) {
              <section class="nb-stats">
                <div class="nb-stat"><app-icon name="book" [size]="22" /><strong>{{ d.stats.total }}</strong><span>{{ i18n.t('vocab.words') }}</span></div>
                <div class="nb-stat due"><app-icon name="cards" [size]="22" /><strong>{{ d.stats.due }}</strong><span>{{ i18n.t('vocab.due') }}</span></div>
                <div class="nb-stat ok"><app-icon name="trophy" [size]="22" /><strong>{{ d.stats.mastered }}</strong><span>{{ i18n.t('vocab.mastered') }}</span></div>
              </section>

              <section class="nb-cta">
                <div class="nb-cta-text">
                  <strong>{{ d.stats.due ? i18n.plural('vocab.review', d.stats.due) : i18n.t('vocab.allDone') }}</strong>
                  <span class="muted small">{{ i18n.t('vocab.hint') }}</span>
                  <div class="nb-bar" [attr.aria-label]="i18n.t('vocab.progress', { p: masteredPct() })">
                    <span [style.width.%]="masteredPct()"></span>
                  </div>
                  <span class="muted small">{{ i18n.t('vocab.progress', { p: masteredPct() }) }}</span>
                </div>
                <button class="primary" type="button" [disabled]="d.stats.due === 0 || loadingReview()" (click)="startReview()">
                  @if (loadingReview()) { <app-busy-icon kind="cards" /> {{ i18n.t('vocab.preparing') }} }
                  @else { <app-icon name="cards" [size]="18" /> {{ i18n.t('vocab.start') }} }
                </button>
              </section>

              <div class="nb-toolbar">
                <div class="nb-tabs" role="tablist">
                  @for (t of tabs; track t) {
                    <button type="button" role="tab" [class.on]="filter() === t" [attr.aria-selected]="filter() === t" (click)="filter.set(t)">
                      {{ i18n.t(tabLabel[t]) }} <span>{{ count(t) }}</span>
                    </button>
                  }
                </div>
                <label class="nb-search">
                  <app-icon name="search" [size]="18" />
                  <input type="search" name="q" [(ngModel)]="query" [placeholder]="i18n.t('vocab.search')" [attr.aria-label]="i18n.t('vocab.searchAria')" />
                </label>
              </div>

              @for (g of groups(); track g.slug) {
                <section class="nb-group">
                  <h2 class="nb-group-title">
                    @if (g.slug) { <img sizes="32px" [srcset]="srcset(g.slug)" [src]="img(g.slug)" alt="" width="32" height="32" /> }
                    {{ g.title }} <span class="muted">· {{ g.items.length }}</span>
                  </h2>
                  <ul class="nb-list">
                    @for (w of g.items; track w.id) {
                      <li class="nb-row">
                        <div class="nb-main">
                          <p class="nb-term">
                            <strong>{{ w.term }}</strong>
                            @if (speech.canSpeak) {
                              <button type="button" class="nb-icon-btn" (click)="say(w.term)" [attr.aria-label]="i18n.t('vocab.listen', { term: w.term })">@if (speech.preparingText() === w.term) { <app-voice-prep [size]="16" /> } @else { <app-icon [name]="speech.speakingText() === w.term ? 'stop' : 'volume'" [size]="16" /> }</button>
                            }
                            <span class="nb-sep" aria-hidden="true">—</span>
                            <bdi class="nb-tr">{{ w.translation }}</bdi>
                          </p>
                          @if (w.example) { <p class="nb-ex">{{ w.example }}</p> }
                        </div>
                        <div class="nb-side">
                          <span class="nb-status" [class]="'nb-status ' + status(w)" [title]="i18n.t('vocab.memory', { box: w.box, max: maxBox })">
                            {{ statusLabel(w) }}
                          </span>
                          @if (w.due) { <span class="nb-due" [title]="i18n.t('vocab.dueBadge')"></span> }
                          <button class="nb-icon-btn danger" type="button" (click)="remove(w)" [attr.aria-label]="i18n.t('vocab.removeAria', { term: w.term })"><app-icon name="trash" [size]="16" /></button>
                        </div>
                      </li>
                    }
                  </ul>
                </section>
              } @empty {
                <p class="muted nb-nomatch">{{ query ? i18n.t('vocab.noMatch', { q: query }) : i18n.t('vocab.noneInTab') }}</p>
              }
            } @else {
              <div class="nb-empty">
                <span class="nb-empty-icon"><app-icon name="book" [size]="40" /></span>
                <h2>{{ i18n.t('vocab.emptyTitle') }}</h2>
                <p class="muted">{{ i18n.t('vocab.emptySub') }}</p>
                <a class="primary" routerLink="/scenes">{{ i18n.t('vocab.emptyCta') }}</a>
              </div>
            }
          } @else if (!error()) {
            <!-- Le carnet s'ouvre : les compteurs, l'invitation à réviser et les premières lignes de mots, à leur place. -->
            <div role="status" [attr.aria-label]="i18n.t('load.notebook')">
              <div class="nb-stats" aria-hidden="true">@for (i of [1, 2, 3]; track i) { <div class="skeleton nb-sk-stat"></div> }</div>
              <div class="skeleton nb-sk-cta" aria-hidden="true"></div>
              <ul class="nb-list" aria-hidden="true">
                @for (i of [1, 2, 3, 4]; track i) {
                  <li class="nb-row">
                    <div class="nb-sk-term"><div class="skeleton sk-line w-30"></div><div class="skeleton sk-line w-50"></div></div>
                    <span class="skeleton nb-sk-status"></span>
                  </li>
                }
              </ul>
            </div>
          }
        }
      }
    </div>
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

  readonly tabs = ['all', 'due', 'mastered'] as const;
  readonly tabLabel: Record<Tab, TextKey> = { all: 'vocab.tabAll', due: 'vocab.tabDue', mastered: 'vocab.tabMastered' };
  filter = signal<Tab>('all');
  img = sceneImage;
  srcset = sceneSrcset;

  masteredPct = computed(() => {
    const s = this.data()?.stats;
    return s && s.total ? Math.round((s.mastered / s.total) * 100) : 0;
  });

  private matches(w: VocabularyItem, tab: Tab) {
    return tab === 'all' || (tab === 'due' ? w.due : w.box >= MAX_BOX);
  }

  count(tab: Tab) {
    return (this.data()?.items ?? []).filter(w => this.matches(w, tab)).length;
  }

  status(w: VocabularyItem) {
    return w.box >= MAX_BOX ? 'mastered' : w.box === 1 ? 'new' : 'learning';
  }

  statusLabel(w: VocabularyItem) {
    const st = this.status(w);
    return st === 'mastered' ? this.i18n.t('vocab.statusMastered')
      : st === 'new' ? this.i18n.t('vocab.statusNew')
      : this.i18n.t('vocab.statusLearning', { box: w.box, max: MAX_BOX });
  }

  /** Mots filtrés, regroupés par scène d'origine (les mots sans scène à la fin). */
  groups() {
    const map = new Map<string, VocabularyItem[]>();
    for (const w of this.filtered().filter(w => this.matches(w, this.filter()))) {
      const key = w.sceneSlug ?? '';
      map.set(key, [...(map.get(key) ?? []), w]);
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : 0))
      .map(([slug, items]) => ({
        slug,
        title: slug ? sceneText(this.i18n, slug, 'title', slug) : this.i18n.t('vocab.otherWords'),
        items,
      }));
  }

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
    if (this.speech.speakingText() === term) { this.speech.stopSpeaking(); return; }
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
