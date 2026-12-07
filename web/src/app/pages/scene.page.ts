import { CostComponent } from '../core/credits';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Message, NewWord, Session, SessionSummary, apiError } from '../core/models';
import { sceneImage, sceneSrcset, sceneText } from '../core/scenes';
import { IconComponent, SCENE_ICON } from '../core/icon.component';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { SpeechService } from '../core/speech.service';
import { CallService } from '../core/call';
import { CallPanelComponent } from './call-panel.component';
import { SessionSummaryComponent } from './session-summary.component';
import { CorrectionComponent, DiffTextComponent } from '../core/correction.component';
import { applyCorrections } from '../core/correction';
import { ReviewLoaderComponent, ScriptLoaderComponent, WritingComponent } from '../core/loaders.component';
import { TranscribingComponent, VoicePrepComponent } from '../core/wait-icons.component';

/** Page de chat d'une scène (/scene/:id) : script, carnet, réplique, puis critique. */
@Component({
  selector: 'app-scene',
  imports: [FormsModule, RouterLink, SessionSummaryComponent, CallPanelComponent, IconComponent, CostComponent, CorrectionComponent, DiffTextComponent,
    WritingComponent, ScriptLoaderComponent, ReviewLoaderComponent, VoicePrepComponent, TranscribingComponent],
  template: `
    @if (session(); as s) {
      <header class="sc-head">
        <a routerLink="/scenes" class="sc-back" [attr.aria-label]="i18n.t('scene.back')"><app-icon name="back" /></a>
        <img class="sc-thumb" sizes="64px" [srcset]="imageSet()" [src]="image()" alt="" width="64" height="64" />
        <div class="sc-title">
          <h1>{{ sceneTitle() }}</h1>
          <p class="sc-meta">
            <span>{{ i18n.t('scenes.with', { role: lower(role()) }) }}</span>
            <span class="ai-tag" [title]="i18n.t('common.aiTagTitle')">{{ i18n.t('common.aiTag') }}</span>
          </p>
          @if (!summary()) { <p class="sc-goal-line"><app-icon name="target" [size]="15" /> {{ sceneDesc() }}</p> }
        </div>
        <div class="sc-actions">
          @if (!summary()) {
            <button type="button" class="sc-chip" (click)="wordsOpen.set(!wordsOpen()); moreOpen.set(false)" [attr.aria-expanded]="wordsOpen()"
                    [title]="i18n.t('scene.notebookAria')" [attr.aria-label]="i18n.t('scene.notebookAria')">
              <app-icon name="book" [size]="18" /> {{ words().length }}
            </button>
            <div class="sc-more">
              <button type="button" class="sc-chip" (click)="moreOpen.set(!moreOpen()); wordsOpen.set(false)" [attr.aria-expanded]="moreOpen()"
                      aria-haspopup="menu" [attr.aria-label]="i18n.t('scene.more')"><app-icon name="more" [size]="18" /></button>
              @if (moreOpen()) {
                <div class="sc-more-menu" role="menu">
                  @if (speech.canSpeak) {
                    <button role="menuitemcheckbox" type="button" [attr.aria-checked]="speech.autoRead()" (click)="speech.setAutoRead(!speech.autoRead())">
                      <app-icon [name]="speech.autoRead() ? 'volume' : 'volume-off'" [size]="16" /> {{ i18n.t('scene.autoTitle') }}
                      <span class="sw" [class.on]="speech.autoRead()"></span>
                    </button>
                  }
                  @if (hasLearnerMessages()) {
                    <button role="menuitem" type="button" [disabled]="ending() || sending()" (click)="moreOpen.set(false); end()">
                      <app-icon name="flag" [size]="16" /> {{ i18n.t('scene.review') }}
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>
      </header>
      @if (!summary() && !ending() && !openingReview()) {
        @if (call.supported) {
          <!-- L'oral d'abord : l'appel est l'action principale de la scène. -->
          <div class="sc-call-cta">
            <span class="sc-call-icon" aria-hidden="true"><app-icon name="phone" [size]="22" /></span>
            <strong class="sc-call-text">{{ i18n.t('scene.callCta', { role: lower(role()) }) }}</strong>
            <button type="button" class="call-start" [disabled]="sending() || ending()" (click)="askCall()">
              <app-icon name="phone" [size]="16" /> {{ i18n.t('scene.callBtn') }} <app-cost action="call_10s" suffix="/10s" />
            </button>
          </div>
        }
      }
    }

    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (consentOpen() || call.state() !== 'idle') {
      <app-call-panel [role]="role()" [icon]="partnerIcon()" [language]="language()" [consent]="consentOpen()"
                      (accept)="call.giveConsent(); consentOpen.set(false); startCall()"
                      (cancel)="consentOpen.set(false)"
                      (closed)="call.close()" />
    }

    @if (summary(); as sum) {
      <app-session-summary [summary]="sum" (restart)="router.navigate(['/scenes'])" />
    } @else if (ending()) {
      <!-- La critique s'écrit : la scène entière est relue et analysée. -->
      <app-review-loader [label]="i18n.t('load.review')" [hint]="i18n.t('load.reviewHint')" />
    } @else if (openingReview()) {
      <app-review-loader [label]="i18n.t('load.reviewOpen')" />
    } @else if (session(); as s) {
      <div class="sc-layout">
        <section class="sc-chat" #scroller aria-live="polite">
          @for (m of messages(); track m.id) {
            @if (m.role === 'Assistant') {
              <div class="sc-row partner">
                <span class="sc-avatar partner" aria-hidden="true"><app-icon [name]="partnerIcon()" [size]="20" /></span>
                <div class="sc-bubble-wrap">
                  <span class="sc-name">{{ role() }}</span>
                  <div class="sc-bubble" dir="auto">
                    {{ m.content }}
                    @if (speech.canSpeak) {
                      <button type="button" class="sc-listen" [class.playing]="speech.speakingText() === m.content" (click)="toggleSpeak(m.content)"
                              [attr.aria-label]="speech.preparingText() === m.content ? i18n.t('load.voice') : speech.speakingText() === m.content ? i18n.t('common.stopListening') : i18n.t('common.listen')">
                        @if (speech.preparingText() === m.content) { <app-voice-prep [size]="16" /> } @else { <app-icon [name]="speech.speakingText() === m.content ? 'stop' : 'volume'" [size]="16" /> }
                      </button>
                    }
                  </div>
                </div>
              </div>
            } @else {
              <div class="sc-row me">
                <div class="sc-bubble-wrap">
                  <!-- La réplique reste telle qu'écrite ou dite ; les passages corrigés y sont seulement surlignés. -->
                  <div class="sc-bubble" dir="auto"><app-diff-text [text]="m.content" [other]="corrected(m)" /></div>
                  @if ((m.corrections.length || m.natural) && m.id !== 'pending') {
                    <app-correction class="sc-review-slot" [original]="m.content" [corrections]="m.corrections" [natural]="m.natural"
                                    [showOriginal]="false" [showPerfect]="false" [sayAgain]="true" [language]="language()" />
                  }
                  @if (!m.corrections.length && !m.natural && !m.unchecked && m.id !== 'pending' && !m.id.startsWith('call-')) {
                    <span class="sc-perfect"><app-icon name="check" [size]="14" /> {{ i18n.t('scene.perfectShort') }}</span>
                  }
                </div>
                <span class="sc-avatar me" aria-hidden="true">{{ initial() }}</span>
              </div>
            }
          }
          @if (sending()) {
            <div class="sc-row partner">
              <span class="sc-avatar partner" aria-hidden="true"><app-icon [name]="partnerIcon()" [size]="20" /></span>
              <div class="sc-bubble typing-bubble"><app-writing [label]="i18n.t('load.writing', { role: role() })" /></div>
            </div>
          }
        </section>

        <aside class="sc-words" [class.open]="wordsOpen()" [attr.aria-label]="i18n.t('scene.notebookAria')">
          <button type="button" class="sc-words-head" (click)="wordsOpen.set(!wordsOpen())" [attr.aria-expanded]="wordsOpen()">
            <app-icon name="book" [size]="18" />
            <span>{{ i18n.t('scene.notebookAria') }}</span>
            <span class="count">{{ words().length }}</span>
          </button>
          <div class="sc-words-list">
            @for (w of words(); track w.term) {
              <div class="sc-word">
                <p><strong>{{ w.term }}</strong> <bdi class="muted">{{ w.translation }}</bdi></p>
                @if (w.example) { <p class="ex">{{ w.example }}</p> }
              </div>
            } @empty {
              <p class="muted small">{{ i18n.t('scene.notebookEmpty') }}</p>
            }
          </div>
        </aside>
      </div>

      <form class="sc-composer" (ngSubmit)="send()">
        @if (speech.canListen) {
          <button type="button" class="sc-round mic" [class.rec]="speech.listening()"
                  [disabled]="sending() || speech.transcribing()"
                  (pointerdown)="micDown($event)" (pointerup)="micUp()" (pointercancel)="micUp()"
                  (keydown.enter)="$event.preventDefault(); toggleMic()" (keydown.space)="$event.preventDefault(); toggleMic()"
                  [attr.aria-label]="speech.transcribing() ? i18n.t('dictation.transcribing') : speech.listening() ? i18n.t('scene.stopDictation') : i18n.t('scene.speak')"
                  [title]="speech.transcribing() ? i18n.t('dictation.transcribing') : speech.listening() ? i18n.t('scene.stopDictation') : i18n.t('scene.dictate')">
            @if (speech.transcribing()) { <app-transcribing /> }
            @else { <app-icon [name]="speech.listening() ? 'stop' : 'mic'" /> }
          </button>
        }
        <input name="text" [(ngModel)]="text" maxlength="1000" autocomplete="off" [attr.aria-label]="i18n.t('scene.inputAria')"
               [disabled]="sending() || speech.transcribing()" [placeholder]="micPlaceholder()" dir="auto" />
        <button class="sc-send" type="submit" [disabled]="sending() || !text.trim()" [attr.aria-label]="i18n.t('scene.send')">
          <span>{{ i18n.t('scene.sendShort') }}</span> <app-cost action="scene_message" /> <app-icon name="send" [size]="18" />
        </button>
      </form>
    } @else if (!error()) {
      <app-script-loader [label]="i18n.t('load.script')" />
    }
`,
})
export class ScenePage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  router = inject(Router);
  auth = inject(AuthService);
  speech = inject(SpeechService);
  call = inject(CallService);
  i18n = inject(I18n);
  /** « Avec le serveur » : minuscule au début du rôle (sauf en arabe, sans majuscules). */
  category = (c: string) => this.i18n.t(`cat.${c}` as TextKey);
  lower = (role: string) => role.charAt(0).toLocaleLowerCase() + role.slice(1);
  consentOpen = signal(false);
  wordsOpen = signal(false);
  moreOpen = signal(false);

  /** Un clic ailleurs ferme le menu ⋯ et le carnet. */
  @HostListener('document:click', ['$event'])
  closePopovers(e: Event) {
    const t = e.target as HTMLElement | null;
    if (t?.closest('.sc-actions, .sc-words')) return;
    this.moreOpen.set(false);
    this.wordsOpen.set(false);
  }

  /** Identifiant de la conversation, lié au paramètre de route :id. */
  id = input.required<string>();

  session = signal<Session | null>(null);
  messages = signal<Message[]>([]);
  words = signal<NewWord[]>([]);
  summary = signal<SessionSummary | null>(null);
  sending = signal(false);
  ending = signal(false);
  /** Scène déjà terminée : sa critique est en cours de chargement. */
  openingReview = signal(false);
  error = signal<string | null>(null);
  text = '';

  role = computed(() => sceneText(this.i18n, this.session()?.scenario.slug ?? '', 'role'));
  sceneTitle = computed(() => { const s = this.session()?.scenario; return s ? sceneText(this.i18n, s.slug, 'title', s.title) : ''; });
  sceneDesc = computed(() => { const s = this.session()?.scenario; return s ? sceneText(this.i18n, s.slug, 'desc', s.description) : ''; });
  image = computed(() => sceneImage(this.session()?.scenario.slug ?? ''));
  imageSet = computed(() => sceneSrcset(this.session()?.scenario.slug ?? ''));
  partnerIcon = computed(() => SCENE_ICON[this.session()?.scenario.slug ?? ''] ?? 'user');
  initial = computed(() => (this.auth.profile()?.displayName.trim()[0] ?? '?').toUpperCase());
  hasLearnerMessages = computed(() => this.messages().some(m => m.role === 'User' && m.id !== 'pending'));

  private scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private justStarted = !!this.router.getCurrentNavigation()?.extras.state?.['justStarted'];
  /** Défi du jour : la scène s'ouvre directement sur l'appel. */
  private autoCall = !!this.router.getCurrentNavigation()?.extras.state?.['autoCall'];

  constructor() {
    // Fait défiler vers le dernier message à chaque nouveau message.
    effect(() => {
      this.messages();
      this.sending();
      const el = this.scroller()?.nativeElement;
      if (el) queueMicrotask(() => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
    });
  }

  async ngOnInit() {
    try {
      const s = await this.api.session(this.id());
      this.session.set(s);
      if (s.endedAt) {
        // Scène terminée (lien ou rechargement) : on affiche directement sa critique.
        this.openingReview.set(true);
        try { this.summary.set(await this.api.summary(s.id)); }
        finally { this.openingReview.set(false); }
        return;
      }
      this.messages.set(s.messages);
      this.words.set([...s.words].reverse());
      const opening = s.messages.at(-1);
      if (this.autoCall && this.call.supported) this.askCall();
      else if (this.justStarted && opening) this.readAloudIfAuto(opening.content);
    } catch (e) {
      this.error.set(apiError(e, this.i18n.t('scene.notFound')));
    }
  }

  ngOnDestroy() {
    this.speech.stopListening();
    this.speech.stopSpeaking();
    if (this.call.state() !== 'idle') {
      this.call.hangUp();
      this.call.close();
    }
  }

  /** Premier appel : on demande d'abord le consentement (voix transmise au service vocal le temps de l'appel). */
  askCall() {
    if (this.call.hasConsent()) this.startCall();
    else this.consentOpen.set(true);
  }

  /** Appel en direct : chaque échange s'ajoute au script, les corrections arrivent ensuite. */
  startCall() {
    const s = this.session();
    if (!s) return;
    this.speech.stopListening();
    this.speech.stopSpeaking();
    let temp = 0;
    this.call.onTurn = t => {
      const added: Message[] = [];
      if (t.learner) added.push({ id: t.learnerMessageId ?? `call-${temp++}`, role: 'User', content: t.learner, corrections: [], createdAt: '', unchecked: true });
      if (t.partner) added.push({ id: `call-${temp++}`, role: 'Assistant', content: t.partner, corrections: [], createdAt: '' });
      this.messages.update(ms => [...ms, ...added]);
    };
    this.call.onCorrection = (id, corrections, natural) =>
      this.messages.update(ms => ms.map(m => (m.id === id ? { ...m, corrections, natural, unchecked: false } : m)));
    this.call.onEnded = () => this.reload(s.id);
    this.call.start(s.id);
  }

  /** Resynchronise le script avec la base (identifiants et corrections définitifs). */
  private async reload(id: string) {
    try {
      const fresh = await this.api.session(id);
      this.messages.set(fresh.messages);
      this.words.set([...fresh.words].reverse());
    } catch { /* le script affiché reste valable */ }
  }

  async send() {
    const session = this.session();
    const text = this.text.trim();
    if (!session || !text) return;
    this.speech.stopListening();
    this.sending.set(true);
    this.error.set(null);

    // Affiche immédiatement le message, puis celui enregistré par le serveur (texte identique, corrections à part).
    const pending: Message = { id: 'pending', role: 'User', content: text, corrections: [], createdAt: '' };
    this.messages.update(ms => [...ms, pending]);
    this.text = '';
    const spoken = this.dictated;
    this.dictated = false;

    try {
      const turn = await this.api.send(session.id, text, spoken);
      this.messages.update(ms => [...ms.filter(m => m.id !== 'pending'), turn.userMessage, turn.assistantMessage]);
      this.words.update(ws => [...turn.newWords.filter(n => !ws.some(w => w.term === n.term)), ...ws]);
      this.readAloudIfAuto(turn.assistantMessage.content);
    } catch (e) {
      this.messages.update(ms => ms.filter(m => m.id !== 'pending'));
      this.text = text;
      this.dictated = spoken;
      this.error.set(apiError(e));
    } finally {
      this.sending.set(false);
    }
  }

  /** Termine la scène et affiche sa critique. */
  async end() {
    const s = this.session();
    if (!s) return;
    this.speech.stopListening();
    this.speech.stopSpeaking();
    this.ending.set(true);
    this.error.set(null);
    try {
      this.summary.set(await this.api.endSession(s.id));
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.ending.set(false);
    }
  }

  /** Dictée : le texte reconnu remplit le champ ; l'apprenant le relit avant d'envoyer. */
  /** Appui long = message vocal (envoyé au relâchement) ; appui court = dictée dans le champ. */
  private pressStart = 0;
  /** La réplique en cours vient (au moins en partie) de la dictée. */
  private dictated = false;
  private sendWhenHeard = false;

  micDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if (this.speech.listening()) { this.speech.stopListening(); return; }
    this.pressStart = Date.now();
    this.sendWhenHeard = false;
    this.toggleMic();
  }

  micUp() {
    if (!this.pressStart) return;
    const held = Date.now() - this.pressStart;
    this.pressStart = 0;
    if (held > 450 && this.speech.listening()) {
      this.sendWhenHeard = true;
      this.speech.stopListening();
    }
  }

  async toggleMic() {
    if (this.speech.listening()) {
      this.speech.stopListening();
      return;
    }
    const before = this.text.trim();
    this.error.set(null);
    try {
      // La dernière réplique du partenaire aide à reconnaître les mots attendus.
      const partner = this.session()?.messages.filter(m => m.role === 'Assistant').at(-1)?.content;
      await this.speech.listen(this.language(), heard => {
        this.text = before ? `${before} ${heard}` : heard;
        this.dictated = true;
        if (this.sendWhenHeard && this.text.trim()) { this.sendWhenHeard = false; this.send(); }
      }, partner);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  /** Panneaux de correction ouverts/fermés à la main ; par défaut seul le dernier message est ouvert. */
  private fixToggles = signal<Record<string, boolean>>({});
  private lastLearnerId = computed(() => this.messages().filter(m => m.role === 'User').at(-1)?.id);
  fixOpen(m: Message) { return this.fixToggles()[m.id] ?? m.id === this.lastLearnerId(); }
  toggleFix(m: Message) { this.fixToggles.update(t => ({ ...t, [m.id]: !this.fixOpen(m) })); }
  errorCount(m: Message) { return m.corrections.filter(c => c.kind !== 'suggestion').length; }

  /** Copie corrigée de la réplique (pour surligner ce qui change) ; la réplique elle-même n'est jamais modifiée. */
  corrected(m: Message) { return applyCorrections(m.content, m.corrections); }

  /** Reprend la version naturelle dans le champ : l'apprenant peut la relire, l'adapter et la renvoyer. */
  useNatural(text: string) {
    this.text = text;
    queueMicrotask(() => (document.querySelector('.sc-composer input') as HTMLInputElement | null)?.focus());
  }

  micPlaceholder() {
    if (this.speech.transcribing()) return this.i18n.t('scene.phTranscribing');
    if (this.speech.listening()) {
      return this.speech.recordMode() ? this.i18n.t('scene.phRecording') : this.i18n.t('scene.phListening');
    }
    return this.i18n.t('scene.phDefault');
  }

  toggleSpeak(text: string) {
    if (this.speech.speakingText() === text) {
      this.speech.stopSpeaking();
      return;
    }
    this.speak(text);
  }

  private readAloudIfAuto(text: string) {
    if (this.speech.autoRead()) this.speak(text);
  }

  private speak(text: string) {
    this.speech.speak(text, this.language(), this.auth.profile()?.level);
  }

  language() {
    return this.session()?.targetLanguage ?? this.auth.profile()?.targetLanguage ?? 'en';
  }
}
