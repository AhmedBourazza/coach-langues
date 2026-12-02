import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { Message, NewWord, Session, SessionSummary, apiError } from '../core/models';
import { sceneText } from '../core/scenes';
import { I18n } from '../core/i18n';
import { SpeechService } from '../core/speech.service';
import { CallService } from '../core/call';
import { CallPanelComponent } from './call-panel.component';
import { SessionSummaryComponent } from './session-summary.component';

/** Page de chat d'une scène (/scene/:id) : script, carnet, réplique, puis critique. */
@Component({
  selector: 'app-scene',
  imports: [FormsModule, RouterLink, SessionSummaryComponent, CallPanelComponent],
  template: `
    <header class="scene-head">
      <a routerLink="/scenes" class="back-link">{{ i18n.t('scene.back') }}</a>
      @if (session(); as s) {
        <div class="scene-heading">
          <h1>{{ sceneTitle() }}</h1>
          <span class="ai-tag" [title]="i18n.t('common.aiTagTitle')">{{ i18n.t('common.aiTag') }}</span>
          <p class="stage-direction">({{ sceneDesc() }})</p>
        </div>
        <div class="coach-controls">
          @if (call.supported && !summary()) {
            <button type="button" class="call-button" [disabled]="sending() || ending()" (click)="askCall()" [title]="i18n.t('scene.callTitle')">
              {{ i18n.t('scene.call') }}
            </button>
          }
          @if (speech.canSpeak && !summary()) {
            <button type="button" class="chip" [class.selected]="speech.autoRead()"
                    [attr.aria-pressed]="speech.autoRead()" (click)="speech.setAutoRead(!speech.autoRead())"
                    [title]="i18n.t('scene.autoTitle')">
              {{ speech.autoRead() ? '🔊' : '🔈' }} {{ i18n.t('scene.auto') }}
            </button>
          }
          @if (hasLearnerMessages() && !summary()) {
            <button type="button" class="secondary" [disabled]="ending() || sending()" (click)="end()">
              @if (ending()) { <span class="spinner" aria-hidden="true"></span> } @else { {{ i18n.t('scene.review') }} }
            </button>
          }
        </div>
      }
    </header>

    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (consentOpen() || call.state() !== 'idle') {
      <app-call-panel [role]="role()" [consent]="consentOpen()"
                      (accept)="call.giveConsent(); consentOpen.set(false); startCall()"
                      (cancel)="consentOpen.set(false)"
                      (closed)="call.close()" />
    }

    @if (summary(); as sum) {
      <app-session-summary [summary]="sum" (restart)="router.navigate(['/scenes'])" />
    } @else if (session(); as s) {
      <div class="stage">
        <div class="script" #scroller aria-live="polite">
          @for (m of messages(); track m.id) {
            <div class="line" [class.learner]="m.role === 'User'" [class.coach]="m.role === 'Assistant'">
              <span class="speaker">{{ m.role === 'User' ? i18n.t('common.you') : role() }}</span>
              <p class="line-text">
                {{ m.content }}
                @if (m.role === 'Assistant' && speech.canSpeak) {
                  <button type="button" class="speak" [class.playing]="speech.speakingText() === m.content"
                          (click)="toggleSpeak(m.content)"
                          [attr.aria-label]="speech.speakingText() === m.content ? i18n.t('common.stopListening') : i18n.t('common.listen')">
                    {{ speech.speakingText() === m.content ? '⏹' : '🔊' }}
                  </button>
                }
              </p>
              @if (m.corrections.length) {
                <div class="margin-notes">
                  @for (c of m.corrections; track $index) {
                    <div class="note">
                      <s>{{ c.original }}</s> → <strong>{{ c.corrected }}</strong>
                      <span class="why" dir="auto">{{ c.explanation }}</span>
                    </div>
                  }
                </div>
              } @else if (m.role === 'User' && m.id !== 'pending') {
                <div class="margin-notes perfect">{{ i18n.t('scene.perfect') }}</div>
              }
            </div>
          }
          @if (sending()) {
            <div class="line thinking">
              <span class="speaker">{{ role() }}</span>
              <p class="line-text"><span class="typing" [attr.aria-label]="i18n.t('scene.thinking')"><i></i><i></i><i></i></span></p>
            </div>
          }
        </div>

        <aside class="notebook" [attr.aria-label]="i18n.t('scene.notebookAria')">
          <h2>{{ i18n.t('scene.notebook') }}</h2>
          @for (w of words(); track w.term) {
            <div class="word">
              <strong>{{ w.term }}</strong> — <bdi>{{ w.translation }}</bdi>
              @if (w.example) { <p>{{ w.example }}</p> }
            </div>
          } @empty {
            <p class="muted small">{{ i18n.t('scene.notebookEmpty') }}</p>
          }
        </aside>
      </div>

      <form class="composer" (ngSubmit)="send()">
        <span class="composer-label">{{ i18n.t('scene.composer') }}</span>
        @if (speech.canListen) {
          <button type="button" class="mic" [class.listening]="speech.listening()"
                  [disabled]="sending() || speech.transcribing()"
                  (click)="toggleMic()"
                  [attr.aria-label]="speech.listening() ? i18n.t('scene.stopDictation') : i18n.t('scene.speak')"
                  [title]="speech.listening() ? i18n.t('scene.stopDictation') : i18n.t('scene.dictate')">
            {{ speech.transcribing() ? '⏳' : speech.listening() ? '⏹' : '🎤' }}
          </button>
        }
        <input name="text" [(ngModel)]="text" maxlength="1000" autocomplete="off" [attr.aria-label]="i18n.t('scene.inputAria')"
               [disabled]="sending() || speech.transcribing()" [placeholder]="micPlaceholder()" />
        <button class="primary" type="submit" [disabled]="sending() || !text.trim()">{{ i18n.t('scene.send') }}</button>
      </form>
    } @else if (!error()) {
      <div class="stage" aria-busy="true">
        <div class="script">
          <div class="skeleton sk-bubble"></div>
          <div class="skeleton sk-bubble me"></div>
          <div class="skeleton sk-bubble"></div>
        </div>
        <aside class="notebook"><div class="skeleton sk-line w-50"></div><div class="skeleton sk-line w-90"></div><div class="skeleton sk-line w-70"></div></aside>
      </div>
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
  consentOpen = signal(false);

  /** Identifiant de la conversation, lié au paramètre de route :id. */
  id = input.required<string>();

  session = signal<Session | null>(null);
  messages = signal<Message[]>([]);
  words = signal<NewWord[]>([]);
  summary = signal<SessionSummary | null>(null);
  sending = signal(false);
  ending = signal(false);
  error = signal<string | null>(null);
  text = '';

  role = computed(() => sceneText(this.i18n, this.session()?.scenario.slug ?? '', 'role'));
  sceneTitle = computed(() => { const s = this.session()?.scenario; return s ? sceneText(this.i18n, s.slug, 'title', s.title) : ''; });
  sceneDesc = computed(() => { const s = this.session()?.scenario; return s ? sceneText(this.i18n, s.slug, 'desc', s.description) : ''; });
  hasLearnerMessages = computed(() => this.messages().some(m => m.role === 'User' && m.id !== 'pending'));

  private scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private justStarted = !!this.router.getCurrentNavigation()?.extras.state?.['justStarted'];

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
        this.summary.set(await this.api.summary(s.id));
        return;
      }
      this.messages.set(s.messages);
      this.words.set([...s.words].reverse());
      const opening = s.messages.at(-1);
      if (this.justStarted && opening) this.readAloudIfAuto(opening.content);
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
      if (t.learner) added.push({ id: t.learnerMessageId ?? `call-${temp++}`, role: 'User', content: t.learner, corrections: [], createdAt: '' });
      if (t.partner) added.push({ id: `call-${temp++}`, role: 'Assistant', content: t.partner, corrections: [], createdAt: '' });
      this.messages.update(ms => [...ms, ...added]);
    };
    this.call.onCorrection = (id, corrections) =>
      this.messages.update(ms => ms.map(m => (m.id === id ? { ...m, corrections } : m)));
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

    // Affiche immédiatement le message (remplacé par la version corrigée renvoyée par le serveur).
    const pending: Message = { id: 'pending', role: 'User', content: text, corrections: [], createdAt: '' };
    this.messages.update(ms => [...ms, pending]);
    this.text = '';

    try {
      const turn = await this.api.send(session.id, text);
      this.messages.update(ms => [...ms.filter(m => m.id !== 'pending'), turn.userMessage, turn.assistantMessage]);
      this.words.update(ws => [...turn.newWords.filter(n => !ws.some(w => w.term === n.term)), ...ws]);
      this.readAloudIfAuto(turn.assistantMessage.content);
    } catch (e) {
      this.messages.update(ms => ms.filter(m => m.id !== 'pending'));
      this.text = text;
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
  async toggleMic() {
    if (this.speech.listening()) {
      this.speech.stopListening();
      return;
    }
    const before = this.text.trim();
    this.error.set(null);
    try {
      await this.speech.listen(this.language(), heard => {
        this.text = before ? `${before} ${heard}` : heard;
      });
    } catch (e) {
      this.error.set((e as Error).message);
    }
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

  private language() {
    return this.session()?.targetLanguage ?? this.auth.profile()?.targetLanguage ?? 'en';
  }
}
