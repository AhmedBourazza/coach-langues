import { CostComponent, CreditsService } from '../core/credits';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SayAgainComponent } from '../core/say-again.component';
import { CallReport } from '../core/call';
import { IconComponent } from '../core/icon.component';
import { CallService } from '../core/call';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

/** Écran d'appel : consentement, connexion, appel en cours (durée, voix, sous-titres, micro, raccrocher), fin. */
@Component({
  selector: 'app-call-panel',
  imports: [RouterLink, CostComponent, IconComponent, SayAgainComponent],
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
          <header class="call-head">
            <div>
              <h2>{{ role() }}</h2>
              <span class="call-sub">{{ status() }} · <span class="ai-tag">{{ i18n.t('common.aiTag') }}</span></span>
            </div>
            @if (call.state() === 'live') {
              <span class="call-meter">
                <span class="call-time">{{ clock(call.seconds()) }}<span class="muted"> / {{ clock(call.maxSeconds()) }}</span></span>
                @if (spent() > 0) { <span class="cost" [title]="i18n.t('credits.callSpent')">−{{ spent() }} ⚡</span> }
              </span>
            }
          </header>

          <div class="call-stage">
            <div class="call-visual" [class.speaking]="call.partnerSpeaking()" aria-hidden="true">
              <span class="ring" [style.transform]="'scale(' + (1 + call.level() * 0.6) + ')'"></span>
              <span class="call-avatar"><app-icon [name]="icon()" [size]="44" /></span>
            </div>
            @if (call.state() === 'live') {
              <p class="call-turn" [class.mine]="!call.partnerSpeaking()" aria-live="polite">
                {{ call.partnerSpeaking() ? i18n.t('call.theySpeak', { role: role() }) : call.muted() ? i18n.t('call.mutedHint') : i18n.t('call.yourTurn') }}
              </p>
            }
          </div>

          @if (call.state() === 'live') {
            <div class="captions" aria-live="polite">
              @if (call.partnerCaption()) {
                <p class="them"><bdi dir="auto">{{ tail(call.partnerCaption()) }}</bdi></p>
              }
              @if (call.learnerCaption()) {
                <p class="me"><span class="speaker">{{ i18n.t('common.you') }}</span> <bdi dir="auto">{{ tail(call.learnerCaption()) }}</bdi></p>
              }
              @if (!call.partnerCaption() && !call.learnerCaption()) { <p class="muted">{{ i18n.t('call.speakAnytime') }}</p> }
            </div>
            @if (call.lastFix(); as f) {
              <!-- Correction en direct, discrète : on ne coupe pas la conversation. -->
              <p class="live-fix" aria-live="polite">
                <span class="live-dot" aria-hidden="true"></span>
                <s>{{ f.original }}</s> → <strong>{{ f.corrected }}</strong>
                <span class="muted">· {{ i18n.t('call.fixCount', { n: call.liveMistakes() }) }}</span>
              </p>
            }
          }

          @if (call.state() === 'ended') {
            <p>{{ endMessage() }}</p>
            @let r = call.report();
            @if (r.learnerWords > 0) {
              <section class="call-report" [attr.aria-label]="i18n.t('report.title')">
                <h3>{{ i18n.t('report.title') }}</h3>
                <div class="report-tiles">
                  <div><strong>{{ clock(r.speakingSeconds) }}</strong><span>{{ i18n.t('report.spoke') }}</span></div>
                  <div><strong>{{ r.wordsPerMinute ?? '–' }}</strong><span>{{ i18n.t('report.wpm') }}</span></div>
                  <div><strong>{{ r.fillers }}</strong><span>{{ i18n.t('report.fillers') }}</span></div>
                </div>
                <p class="report-tip">{{ tip(r) }}</p>
                @if (r.mistakes.length) {
                  @let i = Math.min(mistakeIndex(), r.mistakes.length - 1);
                  @let m = r.mistakes[i];
                  <div class="report-step">
                    <h4>{{ i18n.t('report.mistakes') }}</h4>
                    <span class="muted small">{{ i + 1 }} / {{ r.mistakes.length }}</span>
                  </div>
                  <div class="report-mistake">
                    <p class="small"><s>{{ m.correction.original }}</s> → <strong>{{ m.correction.corrected }}</strong>
                      <span class="why"> · {{ m.correction.explanation }}</span></p>
                    <app-say-again [target]="m.better" [language]="language()" />
                  </div>
                  @if (r.mistakes.length > 1) {
                    <button type="button" class="report-next" (click)="mistakeIndex.set((i + 1) % r.mistakes.length)">{{ i18n.t('shadow.next') }} →</button>
                  }
                }
              </section>
            }
            <p class="muted small">{{ i18n.t('call.added') }}</p>
          }
          @if (call.error()) { <p class="error">{{ call.error() }}</p> }

          @if (call.state() === 'live' || call.state() === 'connecting') {
            <div class="call-controls">
              <button type="button" class="ctl" [class.on]="call.muted()" [disabled]="call.state() !== 'live'"
                      (click)="call.toggleMute()" [attr.aria-pressed]="call.muted()">
                <span class="ctl-icon"><app-icon [name]="call.muted() ? 'mic-off' : 'mic'" [size]="22" /></span>
                <span class="ctl-label">{{ call.muted() ? i18n.t('call.muted') : i18n.t('call.mic') }}</span>
              </button>
              <button type="button" class="ctl" [disabled]="call.state() !== 'live'" (click)="call.ask('repeat')">
                <span class="ctl-icon"><app-icon name="repeat" [size]="22" /></span>
                <span class="ctl-label">{{ i18n.t('call.repeat') }}</span>
              </button>
              <button type="button" class="ctl" [disabled]="call.state() !== 'live'" (click)="call.ask('slower')">
                <span class="ctl-icon"><app-icon name="slow" [size]="22" /></span>
                <span class="ctl-label">{{ i18n.t('call.slower') }}</span>
              </button>
              <button type="button" class="ctl end" (click)="call.hangUp()">
                <span class="ctl-icon"><app-icon name="phone-off" [size]="24" /></span>
                <span class="ctl-label">{{ i18n.t('call.hangup') }}</span>
              </button>
            </div>
          } @else {
            <div class="call-actions">
              <button type="button" class="primary" (click)="closed.emit()">{{ i18n.t('call.back') }}</button>
            </div>
          }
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
  icon = input('user');
  language = input('en');
  mistakeIndex = signal(0);
  Math = Math;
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
    return ['time', 'service', 'hangup', 'credits'].includes(reason)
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

  /** Un conseil, d'après le point le plus faible de l'appel. */
  tip(r: CallReport) {
    if (r.talkShare !== null && r.talkShare < 35) return this.i18n.t('report.tipShare');
    if (r.wordsPerTurn !== null && r.wordsPerTurn < 6) return this.i18n.t('report.tipLonger');
    if (r.fillers >= 5) return this.i18n.t('report.tipFillers');
    return this.i18n.t('report.tipGood');
  }

  clock(total: number) {
    const s = Math.max(0, total);
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  }
}
