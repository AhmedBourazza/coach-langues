import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { SpeechService } from '../core/speech.service';
import { LANGUAGES, MAX_BOX, VocabularyItem, VocabularyList, apiError } from '../core/models';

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
        <span class="eyebrow">Carnet · {{ data() ? (languages[data()!.language] || data()!.language) : '' }}</span>
        <h1>Mon carnet de <em>mots</em></h1>
      </div>
      @if (mode() === 'list' && data(); as d) {
        <button class="primary" type="button" [disabled]="d.stats.due === 0 || loadingReview()" (click)="startReview()">
          {{ d.stats.due ? 'Réviser ' + d.stats.due + ' fiche' + (d.stats.due > 1 ? 's' : '') : 'Rien à réviser' }}
        </button>
      }
    </header>

    @if (error()) { <p class="error">{{ error() }}</p> }

    @switch (mode()) {
      @case ('review') {
        @if (current(); as w) {
          <div class="review-deck">
            <p class="eyebrow">Fiche {{ position() }} sur {{ total() }}</p>
            <div class="progress"><span [style.width.%]="(position() - 1) / total() * 100"></span></div>

            <div class="flashcard">
              <p class="term">
                {{ w.term }}
                @if (speech.canSpeak) {
                  <button type="button" class="speak" (click)="say(w.term)" [attr.aria-label]="'Écouter ' + w.term">🔊</button>
                }
              </p>
              @if (w.example) { <p class="example">« {{ w.example }} »</p> }
              @if (revealed()) {
                <p class="translation">{{ w.translation }}</p>
              }
            </div>

            @if (!revealed()) {
              <button class="primary wide" type="button" (click)="revealed.set(true)">Retourner la fiche</button>
            } @else {
              <div class="answer">
                <button class="secondary" type="button" [disabled]="answering()" (click)="answer(false)">Je ne savais pas</button>
                <button class="primary" type="button" [disabled]="answering()" (click)="answer(true)">Je savais</button>
              </div>
            }
            <button class="link" type="button" (click)="stopReview()">Arrêter la révision</button>
          </div>
        }
      }

      @case ('done') {
        <div class="curtain">
          <h2>Révision terminée.</h2>
          <p class="muted">{{ knownCount() }} fiche(s) sue(s) du premier coup sur {{ reviewedCount() }}.</p>
          <p><button class="primary" type="button" (click)="backToList()">Retour au carnet</button></p>
        </div>
      }

      @default {
        @if (data(); as d) {
          <div class="tally">
            <div><strong>{{ d.stats.total }}</strong><span class="eyebrow">mots</span></div>
            <div><strong>{{ d.stats.due }}</strong><span class="eyebrow">à réviser</span></div>
            <div><strong>{{ d.stats.mastered }}</strong><span class="eyebrow">maîtrisés</span></div>
          </div>

          @if (d.items.length) {
            <input class="search" type="search" name="q" [(ngModel)]="query" placeholder="Chercher dans le carnet…" aria-label="Chercher un mot" />
            <ul class="vocab-list">
              @for (w of filtered(); track w.id) {
                <li class="index-card">
                  <div>
                    <span class="term">{{ w.term }}</span>
                    @if (speech.canSpeak) {
                      <button type="button" class="speak" (click)="say(w.term)" [attr.aria-label]="'Écouter ' + w.term">🔊</button>
                    }
                  </div>
                  <div class="translation">{{ w.translation }}</div>
                  @if (w.example) { <p class="example">{{ w.example }}</p> }
                  <div class="card-foot">
                    <span class="dots" [title]="'Mémorisation : ' + w.box + '/' + maxBox">
                      @for (i of boxes; track i) { <span class="dot" [class.on]="i <= w.box"></span> }
                    </span>
                    @if (w.due) { <span class="badge">à réviser</span> }
                    <button class="link danger small" type="button" (click)="remove(w)" [attr.aria-label]="'Supprimer ' + w.term">Retirer</button>
                  </div>
                </li>
              } @empty {
                <p class="muted">Aucun mot ne correspond à « {{ query }} ».</p>
              }
            </ul>
          } @else {
            <div class="curtain">
              <h2>Ton carnet est vide.</h2>
              <p class="muted">Les mots utiles de tes scènes s’y inscrivent automatiquement.</p>
              <p><a class="primary" routerLink="/coach">Jouer une scène</a></p>
            </div>
          }
        } @else if (!error()) {
          <p class="muted">Chargement…</p>
        }
      }
    }
`,
})
export class VocabularyPage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  speech = inject(SpeechService);

  languages = LANGUAGES;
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
    if (!confirm(`Supprimer « ${w.term} » de ton vocabulaire ?`)) return;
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
      this.error.set(apiError(e, 'Impossible de charger le vocabulaire.'));
    }
  }
}
