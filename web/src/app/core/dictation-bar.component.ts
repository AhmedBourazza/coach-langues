import { Component, HostListener, computed, inject } from '@angular/core';
import { I18n } from './i18n';
import { TranscribingComponent } from './wait-icons.component';
import { SpeechService } from './speech.service';

/**
 * Bandeau affiché pendant une dictée, sur toutes les pages : onde qui suit la voix, chronomètre,
 * rappel de l'arrêt automatique et bouton pour annuler (Échap).
 */
@Component({
  selector: 'app-dictation-bar',
  imports: [TranscribingComponent],
  template: `
    @if (speech.listening()) {
      <div class="dictation-bar" role="status" aria-live="polite">
        <span class="rec-dot" aria-hidden="true"></span>
        <span class="wave" aria-hidden="true">
          @for (b of bars(); track $index) { <i [style.height.%]="b"></i> }
        </span>
        <span class="dictation-time">{{ clock(speech.elapsed()) }} <span class="muted">/ {{ clock(speech.maxSeconds) }}</span></span>
        <span class="dictation-hint">{{ i18n.t('dictation.hint') }}</span>
        <button type="button" class="dictation-stop" (click)="speech.stopListening()">{{ i18n.t('dictation.done') }}</button>
        <button type="button" class="dictation-cancel" (click)="speech.cancelListening()"
                [attr.aria-label]="i18n.t('dictation.cancel')" [title]="i18n.t('dictation.cancel')">✕</button>
      </div>
    } @else if (speech.transcribing()) {
      <div class="dictation-bar" role="status" aria-live="polite">
        <app-transcribing [size]="22" />
        <span class="dictation-wait">{{ i18n.t('dictation.transcribing') }}</span>
      </div>
    }
  `,
})
export class DictationBarComponent {
  speech = inject(SpeechService);
  i18n = inject(I18n);

  /** Onde : 9 barres dont la hauteur suit le volume, avec un léger décalage pour un effet vivant. */
  bars = computed(() => {
    const l = this.speech.level();
    return [0.5, 0.8, 1, 0.7, 0.9, 0.6, 1, 0.75, 0.55].map((k, i) =>
      Math.max(12, Math.min(100, l * 100 * k * (0.85 + 0.15 * Math.sin(this.speech.elapsed() + i)))));
  });

  clock(s: number) {
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  @HostListener('document:keydown.escape') onEscape() { this.speech.cancelListening(); }
}
