import { CostComponent, CreditsService } from '../core/credits';
import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CallService } from '../core/call';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

/** Écran d'appel : consentement, connexion, appel en cours (durée, voix, sous-titres, micro, raccrocher), fin. */
@Component({
  selector: 'app-call-panel',
  imports: [RouterLink, CostComponent],
  template: `
    <div class="call-backdrop" role="dialog" aria-modal="true" [attr.aria-label]="i18n.t('call.aria', { role: role() })">
      <div class="call-card">
        @if (consent()) {
          <span class="eyebrow">{{ i18n.t('call.consentEyebrow') }}</span>
          <h2>{{ i18n.t('call.consentTitle', { role: role() }) }}</h2>
          <p>{{ i18n.t('call.consent1') }} <strong>{{ i18n.t('call.consentAi') }}</strong>{{ i18n.t('call.consent2') }}
            <strong>{{ i18n.t('call.consentTranscript') }}</strong> {{ i18n.t('call.consent3') }}</p>
          <p class="small"><a routerLink="/confidentialite" target="_blank">{{ i18n.t('call.more') }}</a></p>
          <p class="muted small">{{ i18n.t('call.tip') }}</p>
          <div class="call-actions">
            <button type="button" class="secondary" (click)="cancel.emit()">{{ i18n.t('call.cancel') }}</button>
            <button type="button" class="primary" (click)="accept.emit()">{{ i18n.t('call.start') }} <app-cost action="call_10s" suffix="/10s" /></button>
          </div>
        } @else {
          <span class="eyebrow">{{ status() }}</span>
          <h2>{{ role() }}</h2>
          <span class="ai-tag">{{ i18n.t('common.aiTag') }}</span>

          <div class="call-visual" [class.speaking]="call.partnerSpeaking()" aria-hidden="true">
            <span class="ring" [style.transform]="'scale(' + (1 + call.level() * 0.6) + ')'"></span>
            <svg class="call-mark" viewBox="0 0 48 48"><path d="M22 13 11 24l11 11M37 13 26 24l11 11" /></svg>
          </div>

          @if (call.state() === 'live') {
            <p class="call-time">{{ clock(call.seconds()) }} <span class="muted">/ {{ clock(call.maxSeconds()) }}</span>
              @if (spent() > 0) { <span class="cost" [title]="i18n.t('credits.callSpent')">−{{ spent() }} ⚡</span> }</p>
            <div class="captions" aria-live="polite">
              @if (call.partnerCaption()) {
                <p><span class="speaker">{{ role() }}</span> <bdi dir="auto">{{ tail(call.partnerCaption()) }}</bdi></p>
              }
              @if (call.learnerCaption()) {
                <p class="me"><span class="speaker">{{ i18n.t('common.you') }}</span> <bdi dir="auto">{{ tail(call.learnerCaption()) }}</bdi></p>
              }
              @if (!call.partnerCaption() && !call.learnerCaption()) { <p class="muted">{{ i18n.t('call.speakAnytime') }}</p> }
            </div>
          }

          @if (call.state() === 'ended') {
            <p>{{ endMessage() }}</p>
            <p class="muted small">{{ i18n.t('call.added') }}</p>
          }
          @if (call.error()) { <p class="error">{{ call.error() }}</p> }

          <div class="call-actions">
            @if (call.state() === 'live' || call.state() === 'connecting') {
              <button type="button" class="secondary" [class.selected]="call.muted()" [disabled]="call.state() !== 'live'"
                      (click)="call.toggleMute()" [attr.aria-pressed]="call.muted()">
                {{ call.muted() ? i18n.t('call.muted') : i18n.t('call.mic') }}
              </button>
              <button type="button" class="secondary" [disabled]="call.state() !== 'live'" (click)="call.ask('repeat')">{{ i18n.t('call.repeat') }}</button>
              <button type="button" class="secondary" [disabled]="call.state() !== 'live'" (click)="call.ask('slower')">{{ i18n.t('call.slower') }}</button>
              <button type="button" class="hangup" (click)="call.hangUp()">{{ i18n.t('call.hangup') }}</button>
            } @else {
              <button type="button" class="primary" (click)="closed.emit()">{{ i18n.t('call.back') }}</button>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class CallPanelComponent {
  call = inject(CallService);
  private credits = inject(CreditsService);
  /** Crédits consommés par l'appel en cours (tranches de 10 s entamées). */
  spent = computed(() => Math.ceil(this.call.seconds() / 10) * (this.credits.cost('call_10s') ?? 0));
  i18n = inject(I18n);
  role = input.required<string>();
  consent = input(false);
  accept = output<void>();
  cancel = output<void>();
  closed = output<void>();

  status = computed(() => {
    const state = this.call.state();
    return state === 'idle' ? '' : this.i18n.t(`call.status.${state}` as TextKey);
  });

  endMessage = computed(() => {
    const reason = this.call.endReason() ?? 'hangup';
    return ['time', 'service', 'hangup'].includes(reason)
      ? this.i18n.t(`call.end.${reason}` as TextKey)
      : this.i18n.t('call.end.default');
  });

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
