import { CostComponent, CreditsService } from '../core/credits';
import { Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SayAgainComponent } from '../core/say-again.component';
import { CallReport, CallService, TurnPhase } from '../core/call';
import { IconComponent } from '../core/icon.component';
import { AuthService } from '../core/auth.service';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';

/** Barres de voix : sept barres, plus hautes au centre. */
const BARS = [0.45, 0.7, 0.9, 1, 0.9, 0.7, 0.45];

/** Ce que dit le bandeau de tour pour chaque état. */
const CUES: Record<TurnPhase, { who: 'them' | 'me' | 'none'; icon: string; title: TextKey; hint: TextKey }> = {
  'connecting': { who: 'none', icon: 'phone', title: 'call.phase.connecting', hint: 'call.phase.connectingHint' },
  'partner-thinking': { who: 'them', icon: 'sparkles', title: 'call.phase.thinking', hint: 'call.phase.thinkingHint' },
  'partner-speaking': { who: 'them', icon: 'volume', title: 'call.phase.speaking', hint: 'call.phase.speakingHint' },
  'your-turn': { who: 'me', icon: 'mic', title: 'call.phase.yourTurn', hint: 'call.phase.yourTurnHint' },
  'you-speaking': { who: 'me', icon: 'mic', title: 'call.phase.speakingYou', hint: 'call.phase.speakingYouHint' },
  'you-pausing': { who: 'me', icon: 'mic', title: 'call.phase.pausing', hint: 'call.phase.pausingHint' },
  'muted': { who: 'none', icon: 'mic-off', title: 'call.phase.muted', hint: 'call.phase.mutedHint' },
  'closing': { who: 'none', icon: 'phone-off', title: 'call.phase.closing', hint: 'call.phase.closingHint' },
};

/**
 * Écran d'appel : consentement, puis l'appel en duo (qui a la parole, et le fil de ce qui a été dit), puis le bilan.
 * Chaque indicateur suit un vrai signal : voix du partenaire jouée, réplique en préparation, micro de l'apprenant,
 * silence avant la réponse, correction en cours.
 */
@Component({
  selector: 'app-call-panel',
  imports: [RouterLink, CostComponent, IconComponent, SayAgainComponent],
  template: `
    <div class="call-backdrop" role="dialog" aria-modal="true" [attr.aria-label]="i18n.t('call.aria', { role: role() })">
      <div class="call-card" [class.call-room]="inCall()" [class.call-done]="!consent() && !inCall()">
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
        } @else if (inCall()) {
          <header class="call-head">
            <div class="call-id">
              <span class="call-dot" [class.live]="call.state() === 'live'" aria-hidden="true"></span>
              <div>
                <h2>{{ role() }}</h2>
                <span class="call-sub">{{ status() }} · <span class="ai-tag">{{ i18n.t('common.aiTag') }}</span></span>
              </div>
            </div>
            @if (call.state() === 'live') {
              <span class="call-meter">
                <span class="call-time">{{ clock(call.seconds()) }}<span class="muted"> / {{ clock(call.maxSeconds()) }}</span></span>
                @if (spent() > 0) { <span class="cost" [title]="i18n.t('credits.callSpent')">−{{ spent() }} ⚡</span> }
              </span>
            }
          </header>

          <div class="call-body">
            <!-- Qui a la parole : le partenaire en haut, l'apprenant en bas, le bandeau entre les deux. -->
            <section class="call-stage" [attr.data-phase]="phase()">
              <div class="party them" [class.active]="cue().who === 'them' || phase() === 'connecting'">
                <div class="party-visual">
                  @if (phase() === 'connecting') { <span class="ringing" aria-hidden="true"><i></i><i></i><i></i></span> }
                  <span class="party-avatar"><app-icon [name]="icon()" [size]="38" /></span>
                  @if (phase() === 'partner-thinking') {
                    <span class="thought" aria-hidden="true"><i></i><i></i><i></i></span>
                  }
                </div>
                <div class="party-label">
                  <strong>{{ role() }}</strong>
                  <span class="party-state">{{ partnerState() }}</span>
                </div>
                <span class="vbars" [class.on]="phase() === 'partner-speaking'" [class.synthetic]="call.partnerSynthetic()" aria-hidden="true">
                  @for (w of bars; track $index) { <i [style.transform]="'scaleY(' + bar(call.partnerLevel(), w) + ')'"></i> }
                </span>
              </div>

              <div class="call-cue" [attr.data-who]="cue().who" role="status" aria-live="polite">
                <span class="cue-icon" aria-hidden="true">
                  @if (phase() === 'partner-thinking') { <span class="cue-dots"><i></i><i></i><i></i></span> }
                  @else if (phase() === 'closing' && reviewing()) { <span class="pen-scan"></span> }
                  @else { <app-icon [name]="cue().icon" [size]="22" /> }
                </span>
                <span class="cue-text">
                  <strong>{{ cueTitle() }}</strong>
                  <span>{{ cueHint() }}</span>
                </span>
              </div>

              <div class="party me" [class.active]="cue().who === 'me'" [class.muted]="call.muted()">
                <div class="party-visual">
                  @if (phase() === 'you-pausing') {
                    <!-- Silence avant la réponse : l'anneau se remplit pendant la patience du partenaire. -->
                    @for (k of [call.pauseKey()]; track k) {
                      <svg class="patience" viewBox="0 0 100 100" aria-hidden="true">
                        <circle cx="50" cy="50" r="46" [style.animation-duration.ms]="call.patienceMs()" />
                      </svg>
                    }
                  }
                  @if (phase() === 'your-turn') { <span class="breath" aria-hidden="true"></span> }
                  <span class="party-avatar">{{ initial() }}</span>
                  @if (call.muted()) { <span class="party-badge" aria-hidden="true"><app-icon name="mic-off" [size]="14" /></span> }
                </div>
                <div class="party-label">
                  <strong>{{ i18n.t('common.you') }}</strong>
                  <span class="party-state">{{ myState() }}</span>
                </div>
                <span class="vbars" [class.on]="phase() === 'you-speaking'" aria-hidden="true">
                  @for (w of bars; track $index) { <i [style.transform]="'scaleY(' + bar(call.level(), w) + ')'"></i> }
                </span>
              </div>
            </section>

            <!-- Fil de l'appel : le partenaire à gauche, l'apprenant à droite, chacun avec son identité. -->
            <section class="call-thread" #thread [attr.aria-label]="i18n.t('call.thread')">
              <!-- Le fil résume ; la correction complète de chaque phrase est dans la conversation de la scène. -->
              <header class="call-thread-head">
                <span>{{ i18n.t('call.threadHead') }}</span>
                <span class="call-thread-hint"><app-icon name="chat" [size]="13" /> {{ i18n.t('call.fullFixes') }}</span>
              </header>
              @for (line of call.lines(); track line.key) {
                <div class="cl" [class.them]="line.who === 'partner'" [class.me]="line.who === 'learner'">
                  @if (line.who === 'partner') { <span class="cl-avatar" aria-hidden="true"><app-icon [name]="icon()" [size]="16" /></span> }
                  <div class="cl-body">
                    <span class="cl-name">{{ line.who === 'partner' ? role() : i18n.t('common.you') }}</span>
                    <p class="cl-bubble" dir="auto">{{ line.text }}</p>
                    @switch (line.review.state) {
                      @case ('checking') {
                        <span class="cl-review checking"><span class="pen-scan" aria-hidden="true"></span>{{ i18n.t('call.checking') }}</span>
                      }
                      @case ('fixed') {
                        @if (line.review.state === 'fixed') {
                          <span class="cl-review fixed">
                            @if (line.review.first.category === 'language') {
                              <em>{{ i18n.t('cat.language') }}</em>
                              @if (line.review.first.corrected) { → <strong dir="auto">{{ line.review.first.corrected }}</strong> }
                            } @else {
                              <s>{{ line.review.first.original }}</s> → <strong>{{ line.review.first.corrected }}</strong>
                            }
                            @if (line.review.count > 1) { <span class="cl-more">+{{ line.review.count - 1 }}</span> }
                          </span>
                        }
                      }
                      @case ('clean') {
                        <span class="cl-review clean"><app-icon name="check" [size]="13" /> {{ i18n.t('call.perfect') }}</span>
                      }
                    }
                  </div>
                  @if (line.who === 'learner') { <span class="cl-avatar me" aria-hidden="true">{{ initial() }}</span> }
                </div>
              }
              @if (call.learnerCaption()) {
                <div class="cl me live">
                  <div class="cl-body">
                    <span class="cl-name">{{ i18n.t('common.you') }} <span class="cl-live">{{ i18n.t('call.live') }}</span></span>
                    <p class="cl-bubble" dir="auto">{{ call.learnerCaption() }}</p>
                  </div>
                  <span class="cl-avatar me" aria-hidden="true">{{ initial() }}</span>
                </div>
              }
              @if (call.partnerCaption()) {
                <div class="cl them live">
                  <span class="cl-avatar" aria-hidden="true"><app-icon [name]="icon()" [size]="16" /></span>
                  <div class="cl-body">
                    <span class="cl-name">{{ role() }} <span class="cl-live">{{ i18n.t('call.live') }}</span></span>
                    <p class="cl-bubble" dir="auto">{{ call.partnerCaption() }}</p>
                  </div>
                </div>
              }
              @if (!call.lines().length && !call.learnerCaption() && !call.partnerCaption()) {
                <p class="call-thread-empty">{{ i18n.t('call.threadEmpty') }}</p>
              }
            </section>
          </div>

          <div class="call-controls">
            <button type="button" class="ctl" [class.on]="call.muted()" [disabled]="call.state() !== 'live' || call.closing()"
                    (click)="call.toggleMute()" [attr.aria-pressed]="call.muted()">
              <span class="ctl-icon"><app-icon [name]="call.muted() ? 'mic-off' : 'mic'" [size]="22" /></span>
              <span class="ctl-label">{{ call.muted() ? i18n.t('call.muted') : i18n.t('call.mic') }}</span>
            </button>
            <button type="button" class="ctl" [disabled]="!canAsk()" (click)="call.ask('repeat')" [title]="canAsk() ? '' : i18n.t('call.waitTurn')">
              <span class="ctl-icon"><app-icon name="repeat" [size]="22" /></span>
              <span class="ctl-label">{{ i18n.t('call.repeat') }}</span>
            </button>
            <button type="button" class="ctl" [disabled]="!canAsk()" (click)="call.ask('slower')" [title]="canAsk() ? '' : i18n.t('call.waitTurn')">
              <span class="ctl-icon"><app-icon name="slow" [size]="22" /></span>
              <span class="ctl-label">{{ i18n.t('call.slower') }}</span>
            </button>
            <button type="button" class="ctl end" [disabled]="call.closing()" (click)="call.hangUp()">
              <span class="ctl-icon"><app-icon name="phone-off" [size]="24" /></span>
              <span class="ctl-label">{{ i18n.t('call.hangup') }}</span>
            </button>
          </div>
        } @else {
          <!-- Fin d'appel : le bilan oral, le stylo rouge, et où lire la correction complète. -->
          @let r = call.report();
          <header class="call-head">
            <div class="call-id">
              <span class="cd-badge" aria-hidden="true"><app-icon [name]="call.state() === 'ended' ? 'phone-off' : 'x'" [size]="18" /></span>
              <div>
                <h2>{{ role() }}</h2>
                <span class="call-sub">{{ status() }} · <span class="ai-tag">{{ i18n.t('common.aiTag') }}</span></span>
              </div>
            </div>
            @if (call.state() === 'ended' && r.seconds > 0) {
              <span class="cd-length">{{ i18n.t('report.duration', { time: clock(r.seconds) }) }}</span>
            }
          </header>

          <div class="cd">
            @if (call.state() === 'ended') {
              <p class="cd-end">{{ endMessage() }}</p>

              @if (r.learnerWords > 0) {
                <section class="cd-block" [attr.aria-label]="i18n.t('report.title')">
                  <h3 class="cd-title">{{ i18n.t('report.title') }}</h3>
                  <div class="cd-stats">
                    <div><strong>{{ clock(r.speakingSeconds) }}</strong><span>{{ i18n.t('report.spoke') }}</span></div>
                    <div><strong>{{ r.wordsPerMinute ?? '–' }}</strong><span>{{ i18n.t('report.wpm') }}</span></div>
                    <div><strong>{{ r.wordsPerTurn ?? '–' }}</strong><span>{{ i18n.t('report.perTurn') }}</span></div>
                    <div><strong>{{ r.fillers }}</strong><span>{{ i18n.t('report.fillers') }}</span></div>
                  </div>

                  @if (r.talkShare !== null) {
                    <!-- Part de chacun, aux couleurs de l'appel : l'apprenant en vert, le partenaire en moutarde. -->
                    <div class="cd-share">
                      <span class="cd-label">{{ i18n.t('report.whoSpoke') }}</span>
                      <div class="cd-bar" aria-hidden="true">
                        <span class="me" [style.flex-grow]="r.talkShare"></span>
                        <span class="them" [style.flex-grow]="100 - r.talkShare"></span>
                      </div>
                      <div class="cd-legend">
                        <span class="me"><i aria-hidden="true"></i>{{ i18n.t('common.you') }} · {{ r.talkShare }} %</span>
                        <span class="them"><i aria-hidden="true"></i>{{ role() }} · {{ 100 - r.talkShare }} %</span>
                      </div>
                    </div>
                  }

                  <p class="cd-tip">
                    <span class="cd-tip-icon" aria-hidden="true"><app-icon name="sparkles" [size]="18" /></span>
                    <span><strong>{{ i18n.t('report.tipLabel') }}</strong>{{ tip(r) }}</span>
                  </p>
                </section>

                <section class="cd-block cd-pen" [attr.aria-label]="i18n.t('report.pen')">
                  <div class="cd-pen-head">
                    <h3 class="cd-title">{{ i18n.t('report.pen') }}</h3>
                    <div class="cd-counts">
                      <span><strong>{{ r.reviewed }}</strong> {{ i18n.t('report.reviewed') }}</span>
                      <span class="clean"><strong>{{ r.clean }}</strong> {{ i18n.t('report.cleanCount') }}</span>
                      <span class="fix"><strong>{{ r.reviewed - r.clean }}</strong> {{ i18n.t('report.toFix') }}</span>
                    </div>
                  </div>

                  @if (r.mistakes.length) {
                    @let i = Math.min(mistakeIndex(), r.mistakes.length - 1);
                    @let m = r.mistakes[i];
                    <div class="cd-mistake">
                      <div class="cd-mistake-top">
                        <span class="cd-label">{{ i18n.t('report.mistakes') }} · {{ i + 1 }} / {{ r.mistakes.length }}</span>
                        @if (r.mistakes.length > 1) {
                          <span class="cd-nav">
                            <button type="button" [attr.aria-label]="i18n.t('report.prev')"
                                    (click)="mistakeIndex.set((i + r.mistakes.length - 1) % r.mistakes.length)"><app-icon name="back" [size]="16" /></button>
                            <button type="button" class="next" [attr.aria-label]="i18n.t('report.next')"
                                    (click)="mistakeIndex.set((i + 1) % r.mistakes.length)"><app-icon name="back" [size]="16" /></button>
                          </span>
                        }
                      </div>
                      @for (k of [i]; track k) {
                        <div class="cd-mistake-body">
                          <p class="cd-fix" dir="auto"><s>{{ m.correction.original }}</s>
                            @if (m.correction.corrected) { → <strong>{{ m.correction.corrected }}</strong> }</p>
                          @if (m.correction.explanation || m.correction.category === 'language') {
                            <p class="cd-why" dir="auto">{{ m.correction.explanation || i18n.t('fix.otherLanguage') }}</p>
                          }
                          @if (m.correction.category !== 'language' || m.correction.corrected) {
                            <app-say-again [target]="m.better" [language]="language()" />
                          }
                        </div>
                      }
                    </div>
                    @if (r.mistakesTotal > r.mistakes.length) {
                      <p class="cd-more">{{ i18n.t('report.moreInChat', { n: r.mistakesTotal - r.mistakes.length }) }}</p>
                    }
                  } @else if (r.reviewed > 0) {
                    <p class="cd-clean"><app-icon name="check" [size]="16" /> {{ i18n.t('report.allClean') }}</p>
                  } @else {
                    <p class="cd-none">{{ i18n.t('report.notReviewed') }}</p>
                  }
                </section>
              } @else {
                <p class="cd-silent">{{ i18n.t('report.silent') }}</p>
              }

              @if (r.sentences > 0) {
                <aside class="cd-where">
                  <span class="cd-where-icon" aria-hidden="true"><app-icon name="chat" [size]="20" /></span>
                  <span><strong>{{ i18n.t('report.whereTitle') }}</strong>{{ i18n.t('report.whereText') }}</span>
                </aside>
              }
            }
            @if (call.error()) { <p class="error">{{ call.error() }}</p> }
          </div>

          <div class="call-actions cd-actions">
            <button type="button" class="primary" (click)="closed.emit()">
              {{ call.state() === 'ended' && r.mistakesTotal > 0 ? i18n.t('report.seeFixes') : i18n.t('call.back') }}
            </button>
          </div>
        }
      </div>
    </div>
  `,
})
export class CallPanelComponent {
  call = inject(CallService);
  private credits = inject(CreditsService);
  private auth = inject(AuthService);
  /** Crédits consommés par l'appel en cours (tranches de 10 s entamées). */
  spent = computed(() => Math.ceil(this.call.seconds() / 10) * (this.credits.cost('call_10s') ?? 0));
  i18n = inject(I18n);
  role = input.required<string>();
  icon = input('user');
  language = input('en');
  mistakeIndex = signal(0);
  Math = Math;
  bars = BARS;
  consent = input(false);
  accept = output<void>();
  cancel = output<void>();
  closed = output<void>();

  private thread = viewChild<ElementRef<HTMLElement>>('thread');

  inCall = computed(() => this.call.state() === 'live' || this.call.state() === 'connecting');
  phase = this.call.phase;
  cue = computed(() => CUES[this.phase()]);
  initial = computed(() => (this.auth.profile()?.displayName.trim()[0] ?? '?').toUpperCase());
  /** « Répète » et « Plus lentement » : seulement quand la parole est à l'apprenant (jamais pour couper le partenaire). */
  canAsk = computed(() => ['your-turn', 'you-pausing', 'muted'].includes(this.phase()));

  /** Une phrase de l'apprenant est encore au stylo rouge (vrai état : correction lancée, pas encore reçue). */
  reviewing = computed(() => this.call.lines().some(l => l.review.state === 'checking'));

  /** La première réplique est l'ouverture : le partenaire décroche, l'apprenant n'a encore rien dit. */
  private opening = computed(() => !this.call.lines().some(l => l.who === 'learner') && !this.call.learnerCaption());

  cueTitle = computed(() => this.phase() === 'partner-thinking' && this.opening()
    ? this.i18n.t('call.phase.opening', { role: this.role() })
    : this.i18n.t(this.cue().title, { role: this.role() }));

  cueHint = computed(() => {
    const phase = this.phase();
    if (phase === 'partner-thinking' && this.opening()) return this.i18n.t('call.phase.openingHint', { role: this.role() });
    if (phase === 'closing' && this.reviewing()) return this.i18n.t('call.phase.closingReview');
    return this.i18n.t(this.cue().hint, { role: this.role() });
  });

  partnerState = computed(() => {
    switch (this.phase()) {
      case 'connecting': return this.i18n.t('call.party.ringing');
      case 'partner-thinking': return this.i18n.t('call.party.thinking');
      case 'partner-speaking': return this.i18n.t('call.party.speaking');
      case 'closing': return this.i18n.t('call.phase.closing');
      default: return this.i18n.t('call.party.listening');
    }
  });

  myState = computed(() => {
    switch (this.phase()) {
      case 'your-turn': return this.i18n.t('call.party.yourTurn');
      case 'you-speaking': return this.i18n.t('call.party.speaking');
      case 'you-pausing': return this.i18n.t('call.party.pausing');
      case 'muted': return this.i18n.t('call.party.muted');
      case 'partner-speaking': return this.i18n.t('call.party.micPaused');
      case 'closing': return this.i18n.t('call.phase.closing');
      default: return this.i18n.t('call.party.listening');
    }
  });

  status = computed(() => {
    const state = this.call.state();
    if (state === 'live' && this.call.closing()) return this.i18n.t('call.status.closing');
    return state === 'idle' ? '' : this.i18n.t(`call.status.${state}` as TextKey);
  });

  endMessage = computed(() => {
    const reason = this.call.endReason() ?? 'hangup';
    return ['time', 'service', 'hangup', 'credits'].includes(reason)
      ? this.i18n.t(`call.end.${reason}` as TextKey)
      : this.i18n.t('call.end.default');
  });

  constructor() {
    // Le fil suit la conversation : il défile vers la dernière réplique.
    effect(() => {
      this.call.lines();
      this.call.partnerCaption();
      this.call.learnerCaption();
      const el = this.thread()?.nativeElement;
      if (el) queueMicrotask(() => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
    });
  }

  /** Hauteur d'une barre de voix (0,12 à 1) d'après le niveau mesuré. */
  bar(level: number, weight: number) {
    return Math.max(0.12, Math.min(1, level * 1.6 * weight + 0.12)).toFixed(2);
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
