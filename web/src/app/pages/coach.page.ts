import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CefrLevel, LANGUAGES, LEVELS, Message, NewWord, Scenario, Session, SessionSummary, apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { SessionSummaryComponent } from './session-summary.component';
import { LogoComponent } from '../core/logo.component';

/** Personnage joué par le partenaire dans chaque scène. */
const SCENE_ROLES: Record<string, string> = {
  restaurant: 'Le serveur',
  hotel: 'La réception',
  directions: 'Un passant',
  doctor: 'La médecin',
  'job-interview': 'La recruteuse',
  bank: 'Le conseiller',
  'small-talk': 'Une collègue',
  complaint: 'Service client',
};

/**
 * Page unique du coach : les thèmes sont affichés en haut, la conversation en dessous.
 * Choisir un thème démarre une nouvelle conversation (et clôt la précédente).
 */
@Component({
  selector: 'app-coach',
  imports: [FormsModule, SessionSummaryComponent, LogoComponent],
  template: `
    <header class="coach-head">
      <div>
        <span class="eyebrow">Salle de répétition</span>
        <h1>Répète en <em>{{ (languages[auth.profile()?.targetLanguage ?? 'en'] || '').toLowerCase() }}</em></h1>
      </div>
      <div class="coach-controls">
        <label class="level-picker"><span class="eyebrow">Niveau</span>
          <select name="level" [ngModel]="auth.profile()?.level" (ngModelChange)="changeLevel($event)" [disabled]="savingLevel()">
            @for (l of levels; track l.value) { <option [value]="l.value">{{ l.label }}</option> }
          </select>
        </label>
        @if (speech.canSpeak) {
          <button type="button" class="chip" [class.selected]="speech.autoRead()"
                  [attr.aria-pressed]="speech.autoRead()" (click)="speech.setAutoRead(!speech.autoRead())"
                  title="Lire automatiquement les répliques de ton partenaire">
            {{ speech.autoRead() ? '🔊' : '🔈' }} Lecture auto
          </button>
        }
        @if (session()?.usage; as u) {
          @if (u.dailyLimit !== null) {
            <span class="ticket-count" title="Répétitions gratuites aujourd'hui">
              <strong>{{ u.sessionsToday }}</strong>/{{ u.dailyLimit }} répétitions
            </span>
          }
        }
      </div>
    </header>
    @if (levelNotice()) { <p class="ok small">{{ levelNotice() }}</p> }

    <nav class="scenes" aria-label="Scènes">
      @for (s of scenarios(); track s.id; let i = $index) {
        <button type="button" class="scene-ticket"
                [class.selected]="session()?.scenario?.id === s.id"
                [attr.aria-current]="session()?.scenario?.id === s.id ? 'true' : null"
                [disabled]="starting() !== null || sending()"
                [title]="isAboveLevel(s) ? s.description + ' (plus difficile que ton niveau)' : s.description"
                (click)="startTheme(s)">
          <span class="scene-no">
            SC. {{ (i + 1).toString().padStart(2, '0') }}
            @if (isAboveLevel(s)) { <span class="badge">{{ s.minLevel }}</span> }
            @if (starting() === s.id) { <span>…</span> }
          </span>
          <span class="scene-title">{{ s.title }}</span>
        </button>
      }
    </nav>

    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (summary(); as sum) {
      <app-session-summary [summary]="sum" (restart)="summary.set(null)" />
    } @else if (session(); as s) {
      <div class="scene-bar">
        <p class="stage-direction">({{ s.scenario.description }})</p>
        @if (hasLearnerMessages()) {
          <button type="button" class="secondary" [disabled]="ending() || sending()" (click)="end()">
            {{ ending() ? 'La critique arrive…' : 'Rideau · voir la critique' }}
          </button>
        }
      </div>

      <div class="stage">
        <div class="script" #scroller aria-live="polite">
          @for (m of messages(); track m.id) {
            <div class="line" [class.learner]="m.role === 'User'" [class.coach]="m.role === 'Assistant'">
              <span class="speaker">{{ m.role === 'User' ? 'Toi' : roleOf(s.scenario.slug) }}</span>
              <p class="line-text">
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
                <div class="margin-notes">
                  @for (c of m.corrections; track $index) {
                    <div class="note">
                      <s>{{ c.original }}</s> → <strong>{{ c.corrected }}</strong>
                      <span class="why">{{ c.explanation }}</span>
                    </div>
                  }
                </div>
              } @else if (m.role === 'User' && m.id !== 'pending') {
                <div class="margin-notes perfect">✓ Parfait !</div>
              }
            </div>
          }
          @if (sending()) {
            <div class="line thinking">
              <span class="speaker">{{ roleOf(s.scenario.slug) }}</span>
              <p class="line-text">(réfléchit à sa réplique…)</p>
            </div>
          }
        </div>

        <aside class="notebook" aria-label="Mots de la scène">
          <h2>Carnet de la scène</h2>
          @for (w of words(); track w.term) {
            <div class="word">
              <strong>{{ w.term }}</strong> — {{ w.translation }}
              @if (w.example) { <p>{{ w.example }}</p> }
            </div>
          } @empty {
            <p class="muted small">Les mots utiles de la scène s’inscrivent ici au fil de la conversation.</p>
          }
        </aside>
      </div>

      <form class="composer" (ngSubmit)="send()">
        <span class="composer-label">TOI —</span>
        @if (speech.canListen) {
          <button type="button" class="mic" [class.listening]="speech.listening()"
                  [disabled]="sending() || speech.transcribing()"
                  (click)="toggleMic()"
                  [attr.aria-label]="speech.listening() ? 'Arrêter la dictée' : 'Parler'"
                  [title]="speech.listening() ? 'Arrêter la dictée' : 'Parler (dictée vocale)'">
            {{ speech.transcribing() ? '⏳' : speech.listening() ? '⏹' : '🎤' }}
          </button>
        }
        <input name="text" [(ngModel)]="text" maxlength="1000" autocomplete="off" aria-label="Ta réplique"
               [disabled]="sending() || speech.transcribing()" [placeholder]="micPlaceholder()" />
        <button class="primary" type="submit" [disabled]="sending() || !text.trim()">Répliquer →</button>
      </form>
    } @else if (!loading()) {
      <div class="curtain">
        <app-logo size="large" [wordmark]="false" />
        <h2>Le rideau est fermé.</h2>
        <p class="muted">Choisis une scène ci-dessus : ton partenaire entre en jeu, tu lui donnes la réplique,
          et il corrige tes phrases au stylo rouge.</p>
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

  /** Nom du personnage joué par le partenaire de scène, affiché comme dans un script. */
  roleOf(slug: string) {
    return SCENE_ROLES[slug] ?? 'Partenaire';
  }

  micPlaceholder() {
    if (this.speech.transcribing()) return 'Transcription en cours…';
    if (this.speech.listening()) {
      return this.speech.recordMode()
        ? 'Enregistrement… parle puis clique sur ⏹ pour terminer'
        : 'Parle maintenant, je t’écoute…';
    }
    return 'Écris ou dicte ta réplique…';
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
    // Amène le billet de la scène en cours dans la zone visible.
    setTimeout(() => document.querySelector('.scene-ticket.selected')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }));
  }
}
