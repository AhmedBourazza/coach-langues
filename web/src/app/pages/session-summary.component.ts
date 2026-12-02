import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionSummary } from '../core/models';

/** « La critique » : bilan affiché à la fin d'une scène, mis en page comme une critique de journal. */
@Component({
  selector: 'app-session-summary',
  imports: [RouterLink],
  template: `
    @let s = summary();
    <article class="review">
      <header class="review-masthead">
        <div>
          <span class="eyebrow">La critique · {{ s.scenarioTitle }}</span>
          @if (s.feedback; as f) {
            <p class="review-headline" dir="auto">« {{ f.headline }} »</p>
          } @else {
            <p class="review-headline">Rideau. La scène est terminée.</p>
            <p class="muted">Aucune réplique, pas de critique.</p>
          }
        </div>
        @if (s.feedback; as f) {
          <div class="stamp" [class]="scoreClass()" [attr.aria-label]="'Note : ' + f.score + ' sur 100'">
            <strong>{{ f.score }}</strong>
            <span>sur 100</span>
          </div>
        }
      </header>

      <div class="review-stats">
        <div><strong>{{ s.stats.learnerMessages }}</strong><span class="eyebrow">répliques</span></div>
        <div><strong>{{ s.stats.messagesWithoutError }}</strong><span class="eyebrow">sans faute</span></div>
        <div><strong>{{ s.stats.newWords }}</strong><span class="eyebrow">mots notés</span></div>
      </div>

      @if (s.feedback; as f) {
        <div class="review-columns">
          <section>
            <h3>Ce qui a marché</h3>
            @if (f.strengths.length) {
              <ul>@for (x of f.strengths; track $index) { <li dir="auto">{{ x }}</li> }</ul>
            } @else {
              <p class="muted">—</p>
            }
          </section>
          <section>
            <h3>À retravailler</h3>
            @for (e of f.recurringErrors; track $index) {
              <div class="error-pattern">
                <p class="pattern" dir="auto"><strong>{{ e.pattern }}</strong></p>
                <p class="example" dir="auto">{{ e.example }}</p>
                <p class="muted small" dir="auto">{{ e.tip }}</p>
              </div>
            } @empty {
              <p class="muted">Rien à signaler, bravo.</p>
            }
          </section>
        </div>

        @if (f.advice) {
          <aside class="director-note">
            <span class="eyebrow">Pour la prochaine fois</span>
            <span class="advice-text" dir="auto">{{ f.advice }}</span>
          </aside>
        }
      }

      @if (s.words.length) {
        <section>
          <h3>Mots notés</h3>
          <ul class="review-words">
            @for (w of s.words; track w.term) { <li><strong>{{ w.term }}</strong> — <bdi>{{ w.translation }}</bdi></li> }
          </ul>
        </section>
      }

      <div class="review-actions">
        @if (s.words.length) { <a class="secondary" routerLink="/vocabulaire">Réviser mon carnet</a> }
        <button class="primary" type="button" (click)="restart.emit()">Nouvelle scène</button>
      </div>
    </article>
  `,
})
export class SessionSummaryComponent {
  summary = input.required<SessionSummary>();
  restart = output<void>();

  scoreClass = computed(() => {
    const score = this.summary().feedback?.score ?? 0;
    return 'stamp ' + (score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low');
  });
}
