import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CallService } from '../core/call';

/** Écran d'appel : consentement, connexion, appel en cours (durée, voix, sous-titres, micro, raccrocher), fin. */
@Component({
  selector: 'app-call-panel',
  imports: [RouterLink],
  template: `
    <div class="call-backdrop" role="dialog" aria-modal="true" [attr.aria-label]="'Appel avec ' + role()">
      <div class="call-card">
        @if (consent()) {
          <span class="eyebrow">Avant ton premier appel</span>
          <h2>Appel avec {{ role().toLowerCase() }}</h2>
          <p>Ton partenaire est joué par une <strong>intelligence artificielle</strong>. Ta voix est transmise à notre
            prestataire vocal le temps de l’appel pour qu’il te réponde. Seule la <strong>transcription</strong> est
            conservée, jamais l’enregistrement.</p>
          <p class="small"><a routerLink="/confidentialite" target="_blank">En savoir plus sur tes données</a></p>
          <p class="muted small">Conseil : mets des écouteurs pour une meilleure qualité.</p>
          <div class="call-actions">
            <button type="button" class="secondary" (click)="cancel.emit()">Annuler</button>
            <button type="button" class="primary" (click)="accept.emit()">Commencer l’appel</button>
          </div>
        } @else {
          <span class="eyebrow">{{ status() }}</span>
          <h2>{{ role() }}</h2>
          <span class="ai-tag">Partenaire IA</span>

          <div class="call-visual" [class.speaking]="call.partnerSpeaking()" aria-hidden="true">
            <span class="ring" [style.transform]="'scale(' + (1 + call.level() * 0.6) + ')'"></span>
            <svg class="call-mark" viewBox="0 0 48 48"><path d="M22 13 11 24l11 11M37 13 26 24l11 11" /></svg>
          </div>

          @if (call.state() === 'live') {
            <p class="call-time">{{ clock(call.seconds()) }} <span class="muted">/ {{ clock(call.maxSeconds()) }}</span></p>
            <div class="captions" aria-live="polite">
              @if (call.partnerCaption()) {
                <p><span class="speaker">{{ role() }}</span> <bdi dir="auto">{{ tail(call.partnerCaption()) }}</bdi></p>
              }
              @if (call.learnerCaption()) {
                <p class="me"><span class="speaker">Toi</span> <bdi dir="auto">{{ tail(call.learnerCaption()) }}</bdi></p>
              }
              @if (!call.partnerCaption() && !call.learnerCaption()) { <p class="muted">Parle quand tu veux…</p> }
            </div>
          }

          @if (call.state() === 'ended') {
            <p>{{ endMessage() }}</p>
            <p class="muted small">L’appel est ajouté au script, avec les corrections au stylo rouge.</p>
          }
          @if (call.error()) { <p class="error">{{ call.error() }}</p> }

          <div class="call-actions">
            @if (call.state() === 'live' || call.state() === 'connecting') {
              <button type="button" class="secondary" [class.selected]="call.muted()" [disabled]="call.state() !== 'live'"
                      (click)="call.toggleMute()" [attr.aria-pressed]="call.muted()">
                {{ call.muted() ? '🔇 Micro coupé' : '🎙 Micro' }}
              </button>
              <button type="button" class="hangup" (click)="call.hangUp()">Raccrocher</button>
            } @else {
              <button type="button" class="primary" (click)="closed.emit()">Retour au script</button>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class CallPanelComponent {
  call = inject(CallService);
  role = input.required<string>();
  consent = input(false);
  accept = output<void>();
  cancel = output<void>();
  closed = output<void>();

  status = computed(() => ({
    idle: '', connecting: 'Connexion…', live: 'En ligne', ended: 'Appel terminé', error: 'Appel impossible',
  })[this.call.state()]);

  endMessage = computed(() => ({
    time: 'Temps d’appel écoulé pour aujourd’hui ou pour cet appel.',
    service: 'La communication a été coupée.',
    hangup: 'Tu as raccroché.',
  } as Record<string, string>)[this.call.endReason() ?? 'hangup'] ?? 'Appel terminé.');

  /** Sous-titres façon film : seulement les derniers mots (le texte complet est dans le script). */
  tail(text: string, max = 140) {
    const t = text.trim();
    if (t.length <= max) return t;
    const cut = t.slice(-max);
    const space = cut.indexOf(' ');
    return '… ' + (space > 0 && space < 30 ? cut.slice(space + 1) : cut);
  }

  clock(total: number) {
    const s = Math.max(0, total);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  }
}
