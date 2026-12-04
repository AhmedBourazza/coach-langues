import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionSummary } from '../core/models';
import { I18n } from '../core/i18n';
import { sceneText } from '../core/scenes';

/** « La critique » : bilan affiché à la fin d'une scène, mis en page comme une critique de journal. */
@Component({
  selector: 'app-session-summary',
  imports: [RouterLink],
  template: `
    @let s = summary();
    <article class="review">
      <header class="review-masthead">
        <div>
          <span class="eyebrow">{{ i18n.t('review.eyebrow', { title: title() }) }}</span>
          @if (s.feedback; as f) {
            <p class="review-headline" dir="auto">« {{ f.headline }} »</p>
          } @else {
            <p class="review-headline">{{ i18n.t('review.curtain') }}</p>
            <p class="muted">{{ i18n.t('review.noLines') }}</p>
          }
        </div>
        @if (s.feedback; as f) {
          <div class="stamp" [class]="scoreClass()" [attr.aria-label]="i18n.t('review.scoreAria', { score: f.score })">
            <strong>{{ f.score }}</strong>
            <span>{{ i18n.t('review.outOf') }}</span>
          </div>
        }
      </header>

      <div class="review-stats">
        <div><strong>{{ s.stats.learnerMessages }}</strong><span class="eyebrow">{{ i18n.t('review.lines') }}</span></div>
        <div><strong>{{ s.stats.messagesWithoutError }}</strong><span class="eyebrow">{{ i18n.t('review.clean') }}</span></div>
        <div><strong>{{ s.stats.newWords }}</strong><span class="eyebrow">{{ i18n.t('review.words') }}</span></div>
      </div>

      @if (s.feedback; as f) {
        <div class="review-columns">
          <section>
            <h3>{{ i18n.t('review.worked') }}</h3>
            @if (f.strengths.length) {
              <ul>@for (x of f.strengths; track $index) { <li dir="auto">{{ x }}</li> }</ul>
            } @else {
              <p class="muted">—</p>
            }
          </section>
          <section>
            <h3>{{ i18n.t('review.rework') }}</h3>
            @for (e of f.recurringErrors.slice(0, 2); track $index) {
              <div class="error-pattern">
                <p class="pattern" dir="auto"><strong>{{ e.pattern }}</strong></p>
                <p class="example" dir="auto">{{ e.example }}</p>
                <p class="muted small" dir="auto">{{ e.tip }}</p>
              </div>
            } @empty {
              <p class="muted">{{ i18n.t('review.nothing') }}</p>
            }
          </section>
        </div>

        @if (f.advice) {
          <aside class="director-note">
            <span class="eyebrow">{{ i18n.t('review.next') }}</span>
            <span class="advice-text" dir="auto">{{ f.advice }}</span>
          </aside>
        }
      }

      @if (s.phrases?.length) {
        <details class="review-more review-phrases">
          <summary>{{ i18n.t('review.phrases') }} <span class="muted">({{ s.phrases?.length }})</span></summary>
          <ul>
            @for (p of s.phrases; track $index) {
              <li>
                <span class="said" dir="auto">{{ p.said }}</span>
                <span class="natural" dir="auto">{{ p.natural }}</span>
              </li>
            }
          </ul>
        </details>
      }

      @if (s.words.length) {
        <details class="review-more">
          <summary>{{ i18n.t('review.wordsTitle') }} <span class="muted">({{ s.words.length }})</span></summary>
          <ul class="review-words">
            @for (w of s.words; track w.term) { <li><strong>{{ w.term }}</strong> — <bdi>{{ w.translation }}</bdi></li> }
          </ul>
        </details>
      }

      <div class="review-actions">
        @if (s.words.length) { <a class="secondary" routerLink="/vocabulaire">{{ i18n.t('review.toNotebook') }}</a> }
        <button class="primary" type="button" (click)="restart.emit()">{{ i18n.t('review.newScene') }}</button>
      </div>
    </article>
  `,
})
export class SessionSummaryComponent {
  summary = input.required<SessionSummary>();
  restart = output<void>();
  i18n = inject(I18n);

  title = computed(() => sceneText(this.i18n, this.summary().scenarioSlug ?? '', 'title', this.summary().scenarioTitle));

  scoreClass = computed(() => {
    const score = this.summary().feedback?.score ?? 0;
    return 'stamp ' + (score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low');
  });
}
