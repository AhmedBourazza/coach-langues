import { Component, ElementRef, OnInit, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { Message, NewWord, Session, apiError } from '../core/models';

@Component({
  selector: 'app-chat',
  imports: [FormsModule, RouterLink],
  template: `
    @if (session(); as s) {
      <header class="chat-head">
        <a routerLink="/scenarios" class="link">← Scénarios</a>
        <h1>{{ s.scenario.title }}</h1>
        @if (!s.endedAt) {
          <button type="button" class="secondary" (click)="end()">Terminer</button>
        } @else {
          <span class="badge">Terminée</span>
        }
      </header>

      <div class="chat-layout">
        <div class="messages" #scroller>
          @for (m of messages(); track m.id) {
            <div class="bubble" [class.me]="m.role === 'User'">
              <p>{{ m.content }}</p>
              @if (m.corrections.length) {
                <ul class="corrections">
                  @for (c of m.corrections; track $index) {
                    <li>
                      <s>{{ c.original }}</s> → <strong>{{ c.corrected }}</strong>
                      <span class="muted">{{ c.explanation }}</span>
                    </li>
                  }
                </ul>
              } @else if (m.role === 'User') {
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

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (!s.endedAt) {
        <form class="composer" (ngSubmit)="send()">
          <input name="text" [(ngModel)]="text" placeholder="Écris ta réponse…" maxlength="1000"
                 autocomplete="off" [disabled]="sending()" />
          <button class="primary" type="submit" [disabled]="sending() || !text.trim()">Envoyer</button>
        </form>
      }
    } @else if (error()) {
      <p class="error">{{ error() }}</p>
    } @else {
      <p class="muted">Chargement…</p>
    }
  `,
})
export class ChatPage implements OnInit {
  private api = inject(ApiService);

  /** Lié au paramètre de route :id (withComponentInputBinding). */
  id = input.required<string>();

  session = signal<Session | null>(null);
  messages = signal<Message[]>([]);
  words = signal<NewWord[]>([]);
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
      const s = await this.api.session(this.id());
      this.session.set(s);
      this.messages.set(s.messages);
    } catch (e) {
      this.error.set(apiError(e, 'Session introuvable.'));
    }
  }

  async send() {
    const text = this.text.trim();
    if (!text) return;
    this.sending.set(true);
    this.error.set(null);

    // Affiche immédiatement le message de l'apprenant (remplacé par la version corrigée du serveur).
    const pending: Message = { id: 'pending', role: 'User', content: text, corrections: [], createdAt: '' };
    this.messages.update(ms => [...ms, pending]);
    this.text = '';

    try {
      const turn = await this.api.send(this.id(), text);
      this.messages.update(ms => [...ms.filter(m => m.id !== 'pending'), turn.userMessage, turn.assistantMessage]);
      this.words.update(ws => [...turn.newWords.filter(n => !ws.some(w => w.term === n.term)), ...ws]);
    } catch (e) {
      this.messages.update(ms => ms.filter(m => m.id !== 'pending'));
      this.text = text;
      this.error.set(apiError(e));
    } finally {
      this.sending.set(false);
    }
  }

  async end() {
    await this.api.endSession(this.id());
    this.session.update(s => (s ? { ...s, endedAt: new Date().toISOString() } : s));
  }
}
