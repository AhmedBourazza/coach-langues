import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LANGUAGES, LEVELS, Message, NewWord, Scenario, Session, SessionSummary, apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { SessionSummaryComponent } from './session-summary.component';

/**
 * Page unique du coach : les thèmes sont affichés en haut, la conversation en dessous.
 * Choisir un thème démarre une nouvelle conversation (et clôt la précédente).
 */
@Component({
  selector: 'app-coach',
  imports: [FormsModule, SessionSummaryComponent],
  template: `
    <section class="themes" aria-label="Thèmes">
      <div class="themes-head">
        <h1>Coach — {{ languages[auth.profile()?.targetLanguage ?? 'en'] }}</h1>
        <label class="level-picker">Niveau
          <select name="level" [ngModel]="auth.profile()?.level" (ngModelChange)="changeLevel($event)" [disabled]="savingLevel()">
            @for (l of levels; track l.value) { <option [value]="l.value">{{ l.label }}</option> }
          </select>
        </label>
        @if (speech.canSpeak) {
          <button type="button" class="chip" [class.selected]="speech.autoRead()"
                  [attr.aria-pressed]="speech.autoRead()" (click)="speech.setAutoRead(!speech.autoRead())"
                  title="Lire automatiquement les réponses du coach">
            {{ speech.autoRead() ? '🔊 Lecture auto' : '🔈 Lecture auto' }}
          </button>
        }
        @if (session()?.usage; as u) {
          @if (u.dailyLimit !== null) {
            <span class="muted small">{{ u.sessionsToday }}/{{ u.dailyLimit }} conversations aujourd'hui</span>
          }
        }
      </div>
      @if (levelNotice()) { <p class="ok small">{{ levelNotice() }}</p> }
      <div class="theme-list">
        @for (s of scenarios(); track s.id) {
          <button type="button" class="chip theme"
                  [class.selected]="session()?.scenario?.id === s.id"
                  [disabled]="starting() !== null || sending()"
                  [title]="isAboveLevel(s) ? s.description + ' (plus difficile que ton niveau)' : s.description"
                  (click)="startTheme(s)">
            {{ s.title }}
            @if (isAboveLevel(s)) { <span class="badge">{{ s.minLevel }}</span> }
            @if (starting() === s.id) { <span class="muted">…</span> }
          </button>
        }
      </div>
    </section>

    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (summary(); as sum) {
      <app-session-summary [summary]="sum" (restart)="summary.set(null)" />
    } @else if (session(); as s) {
      <div class="theme-bar">
        <p class="muted small theme-desc">{{ s.scenario.description }}</p>
        @if (hasLearnerMessages()) {
          <button type="button" class="secondary" [disabled]="ending() || sending()" (click)="end()">
            {{ ending() ? 'Bilan en cours…' : 'Terminer et voir le bilan' }}
          </button>
        }
      </div>

      <div class="chat-layout">
        <div class="messages" #scroller>
          @for (m of messages(); track m.id) {
            <div class="bubble" [class.me]="m.role === 'User'">
              <p>
                {{ m.content }}
                @if (m.role === 'Assistant' && speech.canSpeak) {
                  <button type="button" class="speak" [class.playing]="speech.speakingText() === m.content"
                          (click)="toggleSpeak(m.content)"
                          [attr.aria-label]="speech.speakingText() === m.content ? 'Arrêter la lecture' : 'Écouter'">
                    {{ speech.speakingText() === m.content ? '⏹' : '🔊' }}
                  </button>
                }
              </p>
              @if (m.corrections.length) {
                <ul class="corrections">
                  @for (c of m.corrections; track $index) {
                    <li>
                      <s>{{ c.original }}</s> → <strong>{{ c.corrected }}</strong>
                      <span class="muted">{{ c.explanation }}</span>
                    </li>
                  }
                </ul>
              } @else if (m.role === 'User' && m.id !== 'pending') {
                <span class="ok">✓ Parfait</span>
              }
            </div>
          }
          @if (sending()) { <div class="bubble typing">…</div> }
        </div>

        <aside class="card words">
          <h2>Mots nouveaux</h2>
          @for (w of words(); track w.term) {
            <div class="word">
              <strong>{{ w.term }}</strong> — {{ w.translation }}
              @if (w.example) { <p class="muted">{{ w.example }}</p> }
            </div>
          } @empty {
            <p class="muted">Les mots utiles de la conversation apparaîtront ici.</p>
          }
        </aside>
      </div>

      <form class="composer" (ngSubmit)="send()">
        @if (speech.canListen) {
          <button type="button" class="mic" [class.listening]="speech.listening()"
                  [disabled]="sending() || speech.transcribing()"
                  (click)="toggleMic()"
                  [attr.aria-label]="speech.listening() ? 'Arrêter la dictée' : 'Parler'"
                  [title]="speech.listening() ? 'Arrêter la dictée' : 'Parler (dictée vocale)'">
            {{ speech.transcribing() ? '⏳' : speech.listening() ? '⏹' : '🎤' }}
          </button>
        }
        <input name="text" [(ngModel)]="text" maxlength="1000" autocomplete="off"
               [disabled]="sending() || speech.transcribing()" [placeholder]="micPlaceholder()" />
        <button class="primary" type="submit" [disabled]="sending() || !text.trim()">Envoyer</button>
      </form>
    } @else if (!loading()) {
      <div class="card empty">
        <h2>Choisis un thème ci-dessus pour commencer</h2>
        <p class="muted">Le coach joue le rôle de ton interlocuteur et corrige tes phrases au fil de la conversation.</p>
      </div>
    }
  `,
})
export class CoachPage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  auth = inject(AuthService);
  speech = inject(SpeechService);

  languages = LANGUAGES;
  levels = LEVELS;
  scenarios = signal<Scenario[]>([]);
  savingLevel = signal(false);
  summary = signal<SessionSummary | null>(null);
  ending = signal(false);
  hasLearnerMessages = computed(() => this.messages().some(m => m.role === 'User' && m.id !== 'pending'));
  levelNotice = signal<string | null>(null);
  session = signal<Session | null>(null);
  messages = signal<Message[]>([]);
  words = signal<NewWord[]>([]);
  loading = signal(true);
  starting = signal<number | null>(null);
  sending = signal(false);
  error = signal<string | null>(null);
  text = '';

  private scroller = viewChild<ElementRef<HTMLElement>>('scroller');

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
      const [scenarios, current] = await Promise.all([this.api.scenarios(), this.api.currentSession()]);
      this.scenarios.set(scenarios);
      if (current) this.show(current);
    } catch (e) {
      this.error.set(apiError(e, 'Impossible de charger le coach.'));
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy() {
    this.speech.stopListening();
    this.speech.stopSpeaking();
  }

  async startTheme(s: Scenario) {
    const current = this.session();
    const hasExchange = current?.messages.some(m => m.role === 'User');
    if (current?.scenario.id === s.id && !hasExchange) return; // déjà au début de ce thème
    if (hasExchange && !confirm(`Commencer une nouvelle conversation « ${s.title} » ?`)) return;

    this.starting.set(s.id);
    this.error.set(null);
    try {
      const session = await this.api.startSession(s.id);
      this.show(session);
      this.summary.set(null);
      const opening = session.messages.at(-1);
      if (opening) this.readAloudIfAuto(opening.content);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.starting.set(null);
    }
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

  /** Change le niveau : le coach l'applique dès sa prochaine réplique, même en pleine conversation. */
  async changeLevel(level: CefrLevel) {
    const p = this.auth.profile();
    if (!p || !p.nativeLanguage || !p.targetLanguage || p.level === level) return;
    this.savingLevel.set(true);
    this.error.set(null);
    try {
      await this.auth.updateProfile({
        displayName: p.displayName, nativeLanguage: p.nativeLanguage, targetLanguage: p.targetLanguage,
        level, goal: p.goal,
      });
      this.levelNotice.set(`Niveau ${level} : le coach s'adapte dès sa prochaine réplique.`);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.savingLevel.set(false);
    }
  }

  isAboveLevel(s: Scenario) {
    const order: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
    return order.indexOf(s.minLevel) > order.indexOf(this.auth.profile()?.level ?? 'A1');
  }

  /** Dictée : le texte reconnu remplit le champ ; l'apprenant le relit avant d'envoyer. */
  async toggleMic() {
    if (this.speech.listening()) {
      this.speech.stopListening();
      return;
    }
    const language = this.session()?.targetLanguage ?? this.auth.profile()?.targetLanguage ?? 'en';
    const before = this.text.trim();
    this.error.set(null);
    try {
      await this.speech.listen(language, heard => {
        this.text = before ? `${before} ${heard}` : heard;
      });
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  micPlaceholder() {
    if (this.speech.transcribing()) return 'Transcription en cours…';
    if (this.speech.listening()) {
      return this.speech.recordMode()
        ? 'Enregistrement… parle puis clique sur ⏹ pour terminer'
        : 'Parle maintenant, je t’écoute…';
    }
    return 'Écris ou dicte ta réponse…';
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
    const language = this.session()?.targetLanguage ?? this.auth.profile()?.targetLanguage ?? 'en';
    this.speech.speak(text, language, this.auth.profile()?.level);
  }

  /** Termine la conversation et affiche son bilan. */
  async end() {
    const s = this.session();
    if (!s) return;
    this.speech.stopListening();
    this.speech.stopSpeaking();
    this.ending.set(true);
    this.error.set(null);
    try {
      this.summary.set(await this.api.endSession(s.id));
      this.session.set(null);
      this.messages.set([]);
      this.words.set([]);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.ending.set(false);
    }
  }

  private show(s: Session) {
    this.session.set(s);
    this.messages.set(s.messages);
    this.words.set([...s.words].reverse());
  }
}
