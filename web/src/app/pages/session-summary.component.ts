import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionSummary } from '../core/models';

/** Écran de bilan affiché à la fin d'une conversation. */
@Component({
  selector: 'app-session-summary',
  imports: [RouterLink],
  template: `
    @let s = summary();
    <section class="summary">
      <header class="summary-head card">
        @if (s.feedback; as f) {
          <div class="score" [class]="scoreClass()" [attr.aria-label]="'Score ' + f.score + ' sur 100'">
            <strong>{{ f.score }}</strong><span>/100</span>
          </div>
          <div>
            <p class="muted small">Bilan — {{ s.scenarioTitle }}</p>
            <h2>{{ f.headline }}</h2>
          </div>
        } @else {
          <div>
            <p class="muted small">Bilan — {{ s.scenarioTitle }}</p>
            <h2>Conversation terminée</h2>
            <p class="muted">Écris au moins un message pour obtenir une analyse de ta conversation.</p>
          </div>
        }
      </header>

      <div class="stats">
        <div class="card stat"><strong>{{ s.stats.learnerMessages }}</strong><span class="muted">messages</span></div>
        <div class="card stat"><strong>{{ s.stats.messagesWithoutError }}</strong><span class="muted">sans faute</span></div>
        <div class="card stat"><strong>{{ s.stats.newWords }}</strong><span class="muted">mots nouveaux</span></div>
      </div>

      @if (s.feedback; as f) {
        <div class="summary-grid">
          @if (f.strengths.length) {
            <div class="card">
              <h3>👍 Tes points forts</h3>
              <ul>@for (x of f.strengths; track $index) { <li>{{ x }}</li> }</ul>
            </div>
          }
          @if (f.recurringErrors.length) {
            <div class="card">
              <h3>🎯 À travailler</h3>
              @for (e of f.recurringErrors; track $index) {
                <div class="error-pattern">
                  <strong>{{ e.pattern }}</strong>
                  <p class="example">{{ e.example }}</p>
                  <p class="muted small">{{ e.tip }}</p>
                </div>
              }
            </div>
          }
        </div>

        @if (f.advice) {
          <div class="card advice"><strong>Conseil pour la prochaine fois :</strong> {{ f.advice }}</div>
        }
      }

      @if (s.words.length) {
        <div class="card">
          <h3>📚 Mots de cette conversation</h3>
          <ul class="summary-words">
            @for (w of s.words; track w.term) { <li><strong>{{ w.term }}</strong> — {{ w.translation }}</li> }
          </ul>
        </div>
      }

      <div class="summary-actions">
        @if (s.words.length) { <a class="secondary" routerLink="/vocabulaire">Réviser mes mots</a> }
        <button class="primary" type="button" (click)="restart.emit()">Nouvelle conversation</button>
      </div>
    </section>
  `,
})
export class SessionSummaryComponent {
  summary = input.required<SessionSummary>();
  restart = output<void>();

  scoreClass = computed(() => {
    const score = this.summary().feedback?.score ?? 0;
    return score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low';
  });
}
