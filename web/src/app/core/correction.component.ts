import { Component, computed, inject, input } from '@angular/core';
import { AuthService } from './auth.service';
import { applyCorrections, diffSides, sameText } from './correction';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';
import { IconComponent } from './icon.component';
import { VoicePrepComponent } from './wait-icons.component';
import { Correction } from './models';
import { SayAgainComponent } from './say-again.component';
import { SpeechService } from './speech.service';

/**
 * Phrase de l'apprenant avec les passages corrigés surlignés.
 * side « original » : ce qui a été retiré ou remplacé ; side « corrected » : ce qui a été ajouté.
 */
@Component({
  selector: 'app-diff-text',
  template: `@for (s of segments(); track $index) {@if (s.changed) {<mark [class]="side() === 'original' ? 'fx-del' : 'fx-ins'">{{ s.text }}</mark>} @else {<ng-container>{{ s.text }}</ng-container>}}`,
})
export class DiffTextComponent {
  text = input.required<string>();
  other = input.required<string>();
  side = input<'original' | 'corrected'>('original');
  segments = computed(() => {
    const d = this.side() === 'original' ? diffSides(this.text(), this.other()) : diffSides(this.other(), this.text());
    return this.side() === 'original' ? d.original : d.corrected;
  });
}

/**
 * Correction d'une phrase, la même partout (scènes et jeux), toujours ouverte :
 * 1. ce que l'apprenant a écrit ou dit, intact, avec les passages fautifs surlignés ;
 * 2. la version corrigée, avec ce qui change surligné ;
 * 3. chaque correction expliquée (avant → après, type d'erreur, pourquoi) ;
 * 4. la version d'un natif, ou « Redis-le » pour s'entraîner à la dire.
 */
@Component({
  selector: 'app-correction',
  imports: [IconComponent, DiffTextComponent, SayAgainComponent, VoicePrepComponent],
  template: `
    @if (showOriginal() || hasFixes() || showPerfect()) {
      <div class="fx-card" [class.has-fixes]="hasFixes()" [class.bare]="!showOriginal()">
        @if (showOriginal()) {
          <div class="fx-block fx-original">
            <span class="fx-label"><app-icon [name]="spoken() ? 'mic' : 'chat'" [size]="13" /> {{ i18n.t(spoken() ? 'fix.youSaid' : 'fix.youWrote') }}</span>
            <p class="fx-text" dir="auto"><app-diff-text [text]="original()" [other]="fixed()" /></p>
          </div>
        }
        @if (hasFixes()) {
          @if (changed()) {
            <div class="fx-block fx-fixed">
              <span class="fx-label"><app-icon name="check" [size]="13" /> {{ i18n.t('fix.corrected') }}</span>
              <p class="fx-text" dir="auto"><app-diff-text [text]="fixed()" [other]="original()" side="corrected" /></p>
            </div>
          }
          @if (corrections().length) {
            <span class="sc-review-tag">✏️ {{ i18n.t('fix.count', { n: corrections().length }) }}</span>
            <ul class="sc-review-list">
              @for (c of corrections(); track $index) {
                <li [class.suggestion]="c.kind === 'suggestion'">
                  <span class="fx" dir="auto"><s>{{ c.original }}</s>
                    @if (c.corrected) { <app-icon name="send" [size]="13" /> <strong>{{ c.corrected }}</strong> }
                    @if (c.category) { <em class="fx-cat">{{ category(c.category) }}</em> }
                  </span>
                  @if (c.explanation || c.category === 'language') {
                    <span class="why" dir="auto">{{ c.explanation || i18n.t('fix.otherLanguage') }}</span>
                  }
                </li>
              }
            </ul>
          }
          @if (sayAgain() && canSayAgain()) {
            <app-say-again [target]="target()" [language]="lang()" [compact]="!natural() && changed()" />
          } @else if (natural(); as nat) {
            <div class="sc-natural">
              <span class="sc-natural-tag"><app-icon name="sparkles" [size]="14" /> {{ i18n.t('natural.title') }}</span>
              <p dir="auto">{{ nat }}</p>
              @if (speech.canSpeak) {
                <div class="sc-natural-actions"><button type="button" (click)="listen(nat)">@if (speech.preparingText() === nat) { <app-voice-prep [size]="15" /> } @else { <app-icon [name]="speech.speakingText() === nat ? 'stop' : 'volume'" [size]="15" /> } {{ i18n.t('natural.listen') }}</button></div>
              }
            </div>
          }
        } @else if (showPerfect()) {
          <span class="sc-perfect"><app-icon name="check" [size]="14" /> {{ i18n.t('scene.perfectShort') }}</span>
        }
      </div>
    }
  `,
})
export class CorrectionComponent {
  /** Texte exact de l'apprenant (écrit, ou transcription de sa voix) : affiché tel quel, jamais remplacé. */
  original = input.required<string>();
  /** Recomposées en NFC : un accent arrivé séparé de sa lettre s'afficherait seul (« tr◌̀s »). */
  corrections = input<Correction[], Correction[] | null | undefined>([], {
    transform: (cs: Correction[] | null | undefined) =>
      (cs ?? []).map(c => ({ ...c, original: c.original?.normalize('NFC') ?? c.original, corrected: c.corrected?.normalize('NFC') ?? c.corrected })),
  });
  natural = input<string | null | undefined>(null);
  /** Version corrigée calculée par le serveur ; à défaut, les corrections sont appliquées ici, sur une copie. */
  corrected = input<string | null | undefined>(null);
  spoken = input(false);
  /** Faux quand la phrase est déjà affichée à côté (bulle de scène, question de Qui suis-je ?). */
  showOriginal = input(true);
  /** « Parfait » quand il n'y a rien à corriger (faux si la réponse n'a pas été jugée sur la langue). */
  showPerfect = input(true);
  /** « Redis-le » : répéter la bonne version à voix haute (scènes). */
  sayAgain = input(false);
  language = input<string>('');

  i18n = inject(I18n);
  speech = inject(SpeechService);
  private auth = inject(AuthService);

  fixed = computed(() => this.corrected() ?? applyCorrections(this.original(), this.corrections()));
  changed = computed(() => !sameText(this.fixed(), this.original()));
  hasFixes = computed(() => this.corrections().length > 0 || !!this.natural());
  target = computed(() => this.natural() || this.fixed());
  /** Rien à redire quand la phrase, dite dans une autre langue, n'a pas reçu sa version dans la langue apprise. */
  canSayAgain = computed(() => !this.corrections().some(c => c.category === 'language' && !c.corrected));
  lang = computed(() => this.language() || this.auth.profile()?.targetLanguage || 'en');
  category = (c: string) => this.i18n.t(`cat.${c}` as TextKey);

  listen(text: string) {
    if (this.speech.speakingText() === text) { this.speech.stopSpeaking(); return; }
    this.speech.speak(text, this.lang(), this.auth.profile()?.level);
  }
}
