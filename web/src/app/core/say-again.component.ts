import { Component, inject, input, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { I18n } from './i18n';
import { IconComponent } from './icon.component';
import { TranscribingComponent, VoicePrepComponent } from './wait-icons.component';
import { SpeechService } from './speech.service';

export interface SaidWord { word: string; ok: boolean; }

/** Mots comparables : minuscules, sans ponctuation ni accents d'apostrophe différents. */
export function words(text: string): string[] {
  return text.toLocaleLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Compare la phrase visée à ce qui a été entendu (plus longue sous-suite commune).
 * Un mot visé absent de la transcription a sans doute été mal prononcé (ou oublié).
 */
export function compareSpoken(target: string, heard: string): { words: SaidWord[]; score: number } {
  const display = target.split(/\s+/).filter(Boolean);
  const t = display.map(w => words(w).join(' '));
  const h = words(heard);
  const n = t.length, m = h.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = t[i] && t[i] === h[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ok = new Array<boolean>(n).fill(false);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (t[i] && t[i] === h[j]) { ok[i] = true; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const scored = t.map((w, k) => ({ w, k })).filter(x => x.w);
  const score = scored.length ? Math.round(100 * scored.filter(x => ok[x.k]).length / scored.length) : 0;
  return { words: display.map((word, k) => ({ word, ok: ok[k] || !t[k] })), score };
}

/**
 * « Redis-le mieux » : l'apprenant écoute la bonne version puis la répète à voix haute.
 * Les mots mal reconnus sont surlignés : c'est là que la prononciation coince.
 */
@Component({
  selector: 'app-say-again',
  imports: [IconComponent, VoicePrepComponent, TranscribingComponent],
  template: `
    <div class="say-again">
      @if (result(); as r) {
        <p class="say-target" dir="auto">
          @for (w of r.words; track $index) {
            @if (w.ok) { <span class="w ok">{{ w.word }}</span> }
            @else { <button type="button" class="w miss" (click)="listen(w.word)" [title]="i18n.t('say.hearWord')">{{ w.word }}</button> }
            {{ ' ' }}
          }
        </p>
        <p class="say-verdict" [class.good]="r.score >= 90">
          <strong>{{ r.score }}%</strong>
          {{ r.other ? i18n.t('say.otherLanguage') : r.score >= 90 ? i18n.t('say.great') : r.score >= 60 ? i18n.t('say.almost') : i18n.t('say.retry') }}
        </p>
      } @else if (!compact()) {
        <p class="say-target" dir="auto"><span class="say-label">{{ i18n.t('say.label') }}</span> {{ target() }}</p>
      }
      <div class="say-actions">
        @if (speech.canListen) {
          <button type="button" class="say-btn" [disabled]="speech.listening() || speech.transcribing()" (click)="tryIt()">
            @if (asking() && speech.transcribing()) { <app-transcribing [size]="15" /> } @else { <app-icon name="mic" [size]="15" /> } {{ result() ? i18n.t('say.again') : i18n.t('say.try') }}
          </button>
        }
        @if (speech.canSpeak) {
          <button type="button" class="say-btn ghost" (click)="listen(target())">
            @if (speech.preparingText() === target()) { <app-voice-prep [size]="15" /> } @else { <app-icon [name]="speech.speakingText() === target() ? 'stop' : 'volume'" [size]="15" /> } {{ i18n.t('natural.listen') }}
          </button>
        }
      </div>
      @if (error()) { <p class="error small">{{ error() }}</p> }
    </div>
  `,
})
export class SayAgainComponent {
  target = input.required<string>();
  language = input.required<string>();
  /** La phrase est déjà affichée juste au-dessus : seulement les boutons (le résultat mot à mot reste affiché). */
  compact = input(false);
  speech = inject(SpeechService);
  i18n = inject(I18n);
  private auth = inject(AuthService);
  result = signal<{ words: SaidWord[]; score: number; other?: boolean } | null>(null);
  error = signal<string | null>(null);
  /** Cette phrase attend sa transcription (le bouton le montre, pas celui des autres phrases). */
  asking = signal(false);

  listen(text: string) {
    if (this.speech.speakingText() === text) { this.speech.stopSpeaking(); return; }
    this.speech.speak(text, this.language(), this.auth.profile()?.level);
  }

  async tryIt() {
    this.error.set(null);
    this.speech.stopSpeaking();
    this.asking.set(true);
    try {
      // Pas de contexte ici : la transcription ne doit pas « deviner » la phrase attendue.
      // Dite dans une autre langue : ce n'est pas la phrase à redire, elle ne compte pas.
      // Redire une phrase est gratuit (dans la limite du jour) : l'exercice le plus utile ne doit rien coûter.
      await this.speech.listen(this.language(), (heard, other) =>
        this.result.set(other ? { ...compareSpoken(this.target(), heard), score: 0, other } : compareSpoken(this.target(), heard)),
        undefined, 'repeat');
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.asking.set(false);
    }
  }
}
