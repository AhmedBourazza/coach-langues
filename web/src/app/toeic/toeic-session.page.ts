import { Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { ToeicAudio } from './toeic-audio';
import { ToeicItemComponent } from './toeic-item.component';
import {
  ANNOUNCED_KINDS, AnswerView, AttemptView, DIRECTION, Direction, ItemView, QuestionClock, ToeicService, answerKey, answerWindow, clock,
  SPACE_PATH, attemptName, firstReadingSet, focusLabel, kindName, modeOf, lastHeard, partName, resumeSet, slots, scrollTop, spaceOf, targetedParts, tk } from './toeic';
import { ToeicModeComponent } from './toeic-ui';

type Stage = 'loading' | 'intro' | 'listen' | 'break' | 'work' | 'error';

const heardKey = (id: string) => `toeic.heard.${id}`;

/**
 * Une séance du TOEIC. Deux façons de travailler :
 * - formative (leçon, entraînement, révision) : une question à la fois, correction immédiate et détaillée, audio
 *   réécoutable ;
 * - évaluation (diagnostic, vérification, mini-examen, examen blanc, entraînement chronométré) : écoute cadencée
 *   entendue une seule fois, puis Reading en navigation libre avec palette, marquage et chrono tenu par le serveur ;
 *   correction à la remise seulement.
 * Chaque réponse est enregistrée aussitôt : la séance se reprend où on l'a laissée.
 * Examen blanc, mini-examen et positionnement se déroulent comme le jour J : une voix enregistrée annonce le Listening
 * puis chaque partie (annonce qu'on peut passer), et chaque partie du Reading commence par sa consigne imprimée.
 */
@Component({
  selector: 'app-toeic-session',
  imports: [RouterLink, IconComponent, ToeicItemComponent, ToeicModeComponent],
  template: `
    @let a = attempt();
    <div class="tx-session" [class.exam]="a && !a.feedback">
      <header class="tx-session-bar">
        <a [routerLink]="quitPath()" class="tx-quit" [attr.aria-label]="i18n.t('toeic.session.quit')" [title]="i18n.t('toeic.session.quitTitle')">
          <app-icon name="x" [size]="18" />
        </a>
        @if (a) {
          <app-toeic-mode [mode]="mode()" [detail]="focus()" />
          <span class="tx-progress-text" aria-live="off">{{ i18n.t('toeic.session.progress', { done: answeredCount(), total: a.questions }) }}</span>
          <span class="tx-progress" aria-hidden="true"><i [style.width.%]="100 * answeredCount() / a.questions"></i></span>
          @if (remaining() !== null) {
            <span class="tx-timer" [class.low]="remaining()! <= 300" [class.critical]="remaining()! <= 60" role="timer" [attr.aria-label]="i18n.t('toeic.session.timeLeft', { time: clock(remaining()!) })">
              <app-icon name="clock" [size]="16" /> {{ clock(remaining()!) }}
            </span>
          }
          @if (!a.feedback && stage() === 'work') {
            <button type="button" class="tx-palette-btn" (click)="togglePalette()" [attr.aria-expanded]="paletteOpen()" aria-controls="tx-palette" #paletteBtn>
              <app-icon name="grid" [size]="16" /> <span>{{ i18n.t('toeic.session.palette') }}</span>
            </button>
          }
        }
      </header>
      <p class="sr-only" aria-live="polite">{{ announce() }}</p>

      @switch (stage()) {
        @case ('loading') { <p class="muted tx-center">{{ i18n.t('toeic.loading') }}</p> }
        @case ('error') {
          <div class="card tx-center">
            <p class="error" role="alert">{{ error() }}</p>
            <a [routerLink]="quitPath()" class="secondary">{{ i18n.t('toeic.back') }}</a>
          </div>
        }
        @case ('intro') {
          <section class="card tx-intro">
            <h1>{{ attemptName(i18n, a!.kind, a!.ref) }}</h1>
            <ul class="tx-rules">
              <li>{{ i18n.t('toeic.session.rule.once') }}</li>
              <li>{{ i18n.t('toeic.session.rule.pace') }}</li>
              @if (hasReading()) { <li>{{ a!.timed && a!.readingSeconds ? i18n.t('toeic.session.rule.readingTimed', { min: (a!.readingSeconds / 60) }) : i18n.t('toeic.session.rule.reading') }}</li> }
              <li>{{ i18n.t('toeic.session.rule.saved') }}</li>
              @if (announcedKind()) { <li>{{ i18n.t('toeic.exams.rule.directions') }}</li> }
            </ul>
            <p class="muted small">{{ i18n.t('toeic.session.headphones') }}</p>
            <button type="button" class="primary" (click)="beginListening()">
              <app-icon name="volume" [size]="18" /> {{ heardIndex() >= 0 ? i18n.t('toeic.session.resumeListening') : i18n.t('toeic.session.startListening') }}
            </button>
          </section>
        }
        @case ('listen') {
          @if (direction(); as d) {
            <section class="card tx-directions" [attr.data-state]="audio.state()">
              <p class="eyebrow">{{ i18n.t('toeic.directions.eyebrow') }}</p>
              <h1>{{ directionTitle(d.number) }}</h1>
              <div class="tx-directions-status" aria-live="polite">
                @switch (audio.state()) {
                  @case ('playing') { <span class="tx-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span> <strong>{{ i18n.t('toeic.directions.playing') }}</strong> }
                  @case ('error') { <span class="error">{{ i18n.t(audio.failure()?.reason === 'voice' ? 'toeic.audio.noVoice' : 'toeic.audio.error') }}</span> }
                  @default { <span class="muted">{{ i18n.t('toeic.audio.loading') }}</span> }
                }
              </div>
              <p class="tx-directions-text" lang="en">{{ d.text }}</p>
              <p class="muted small">{{ i18n.t('toeic.directions.note') }}</p>
              <button type="button" [class]="audio.state() === 'error' ? 'primary' : 'secondary'" (click)="skipDirection()">
                {{ audio.state() === 'error' ? i18n.t('toeic.directions.start') : i18n.t('toeic.directions.skip') }} <app-icon class="tx-flip" name="next" [size]="16" />
              </button>
            </section>
          } @else if (item(); as it) {
            <div class="tx-listen-status" [attr.data-state]="listenView()" aria-live="polite">
              @switch (listenView()) {
                @case ('playing') { <span class="tx-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span> <strong>{{ i18n.t('toeic.session.listening') }}</strong> }
                @case ('answer') {
                  <strong>{{ i18n.t('toeic.session.answerNow') }}</strong>
                  <span class="tx-countdown">{{ countdown() }} s</span>
                  <button type="button" class="secondary" (click)="nextListening()">{{ i18n.t('toeic.session.next') }} <app-icon class="tx-flip" name="next" [size]="16" /></button>
                }
                @case ('error') {
                  <span class="error">{{ i18n.t(audio.failure()?.reason === 'voice' ? 'toeic.audio.noVoice' : 'toeic.audio.error') }}</span>
                  <button type="button" class="secondary" (click)="playListening()">{{ i18n.t('toeic.audio.retry') }}</button>
                  <button type="button" class="link" (click)="nextListening()">{{ i18n.t('toeic.session.skip') }}</button>
                }
                @default { <strong>{{ i18n.t('toeic.audio.loading') }}</strong> }
              }
              <span class="muted small">{{ i18n.t('toeic.session.setOf', { n: set() + 1, total: readingStart() }) }}</span>
            </div>
            @if (audio.browserVoice()) { <p class="muted small tx-note">{{ i18n.t('toeic.audio.browserVoice') }}</p> }
            <app-toeic-item [item]="it" [number]="numberOf()[set()]" [answers]="answers()" audio="none" reveal="none"
                            [interactive]="true" (choose)="choose(it, $event)" />
          }
        }
        @case ('break') {
          <section class="card tx-intro">
            <h1>{{ i18n.t('toeic.session.listeningDone') }}</h1>
            @if (hasReading()) {
              <p>{{ a!.timed && a!.readingSeconds ? i18n.t('toeic.session.readingNextTimed', { min: (a!.readingSeconds / 60) }) : i18n.t('toeic.session.readingNext') }}</p>
              <button type="button" class="primary" (click)="beginReading()" [disabled]="busy()">{{ i18n.t('toeic.session.startReading') }}</button>
            } @else {
              <p>{{ i18n.t('toeic.session.allHeard') }}</p>
              <button type="button" class="primary" (click)="submit()" [disabled]="busy()">{{ i18n.t('toeic.session.seeResult') }}</button>
            }
          </section>
        }
        @case ('work') {
          <h1 class="sr-only">{{ i18n.t(tk('toeic.mode.' + mode())) }}@if (focus()) { · {{ focus() }} }</h1>
          @if (item(); as it) {
            <div class="tx-work" [class.with-palette]="!a!.feedback">
              <div class="tx-work-main">
                @if (a!.feedback && it.part <= 4 && audio.browserVoice()) { <p class="muted small tx-note">{{ i18n.t('toeic.audio.browserVoice') }}</p> }
                @for (d of printed(); track d.number) {
                  <section class="tx-directions-print" [attr.aria-label]="i18n.t('toeic.directions.eyebrow')">
                    <h2>{{ directionTitle(d.number) }}</h2>
                    <p lang="en">{{ d.text }}</p>
                  </section>
                }
                <app-toeic-item [item]="it" [number]="numberOf()[set()]" [answers]="answers()"
                                [audio]="a!.feedback ? 'free' : 'none'" [reveal]="a!.feedback ? 'answered' : 'none'"
                                [flaggable]="!a!.feedback" [interactive]="!listeningLocked(it)"
                                (choose)="choose(it, $event)" (flag)="flag(it, $event)" />
                @if (listeningLocked(it)) { <p class="muted small">{{ i18n.t('toeic.session.listeningLocked') }}</p> }
                @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

                <nav class="tx-steps" [attr.aria-label]="i18n.t('toeic.session.navigation')">
                  <button type="button" class="secondary" (click)="go(set() - 1)" [disabled]="set() <= minSet()">
                    <app-icon class="tx-flip" name="back" [size]="16" /> {{ i18n.t('toeic.session.previous') }}
                  </button>
                  <span class="muted small">{{ i18n.t('toeic.session.setOf', { n: set() + 1, total: a!.items.length }) }}</span>
                  @if (set() < a!.items.length - 1) {
                    <button type="button" [class]="a!.feedback && setComplete() ? 'primary' : 'secondary'" (click)="go(set() + 1)">
                      {{ a!.feedback && !setComplete() ? i18n.t('toeic.session.skip') : i18n.t('toeic.session.next') }} <app-icon class="tx-flip" name="next" [size]="16" />
                    </button>
                  } @else {
                    <button type="button" class="primary" (click)="askSubmit()" [disabled]="busy()">{{ a!.feedback ? i18n.t('toeic.session.seeResult') : i18n.t('toeic.session.submit') }}</button>
                  }
                </nav>
                @if (!a!.feedback && set() < a!.items.length - 1) {
                  <p class="tx-center"><button type="button" class="link" (click)="askSubmit()">{{ i18n.t('toeic.session.submitEarly') }}</button></p>
                }
              </div>

              @if (!a!.feedback) {
                <aside id="tx-palette" class="tx-palette" [class.open]="paletteOpen()" [attr.aria-label]="i18n.t('toeic.session.palette')">
                  <p class="tx-palette-head">
                    <strong>{{ i18n.t('toeic.session.palette') }}</strong>
                    <span class="muted small">{{ i18n.plural('toeic.session.flags', flaggedCount()) }}</span>
                  </p>
                  <ol class="tx-grid">
                    @for (s of allSlots(); track s.number) {
                      @let k = key(s.item.id, s.question.index);
                      <li>
                        <button type="button" [class.done]="answers()[k]?.choice != null" [class.flag]="answers()[k]?.flagged" [class.here]="s.set === set()"
                                [disabled]="s.set < minSet()" (click)="go(s.set); paletteOpen.set(false)"
                                [attr.aria-label]="paletteLabel(s.number, k)" [attr.aria-current]="s.set === set() ? 'step' : null">{{ s.number }}</button>
                      </li>
                    }
                  </ol>
                  <p class="tx-legend muted small">
                    <span><i class="done"></i>{{ i18n.t('toeic.session.legendDone') }}</span>
                    <span><i class="flag"></i>{{ i18n.t('toeic.session.legendFlag') }}</span>
                    <span><i></i>{{ i18n.t('toeic.session.legendOpen') }}</span>
                  </p>
                  <button type="button" class="primary tx-full" (click)="askSubmit()" [disabled]="busy()">{{ i18n.t('toeic.session.submit') }}</button>
                </aside>
              }
            </div>
          }
        }
      }

      @if (confirmOpen()) {
        <div class="tx-dialog-backdrop" (click)="confirmOpen.set(false)">
          <div class="tx-dialog" role="dialog" aria-modal="true" aria-labelledby="tx-confirm-title" (click)="$event.stopPropagation()">
            <h2 id="tx-confirm-title">{{ i18n.t('toeic.session.confirmTitle') }}</h2>
            <p>{{ i18n.plural('toeic.session.open', unansweredCount()) }} · {{ i18n.plural('toeic.session.flags', flaggedCount()) }}</p>
            @if (unansweredCount() > 0) { <p class="muted small">{{ i18n.t('toeic.session.confirmBlank') }}</p> }
            <div class="tx-dialog-actions">
              <button type="button" class="secondary" (click)="confirmOpen.set(false)" #keep>{{ i18n.t('toeic.session.keepGoing') }}</button>
              <button type="button" class="primary" (click)="submit()" [disabled]="busy()">{{ i18n.t('toeic.session.submitNow') }}</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class ToeicSessionPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ToeicService);
  audio = inject(ToeicAudio);
  i18n = inject(I18n);
  protected readonly clock = clock;
  protected readonly kindName = kindName;
  protected readonly attemptName = attemptName;
  protected readonly tk = tk;
  protected readonly key = answerKey;

  attempt = signal<AttemptView | null>(null);
  answers = signal<Record<string, AnswerView>>({});
  set = signal(0);
  stage = signal<Stage>('loading');
  listenState = signal<'loading' | 'playing' | 'answer' | 'error'>('loading');
  /** Ce qu'on affiche : « en cours d'écoute » dès que la voix parle vraiment. */
  listenView = computed(() => (this.listenState() === 'loading' && this.audio.state() === 'playing' ? 'playing' : this.listenState()));
  countdown = signal(0);
  remaining = signal<number | null>(null);
  heardIndex = signal(-1);
  error = signal<string | null>(null);
  announce = signal('');
  busy = signal(false);
  confirmOpen = signal(false);
  paletteOpen = signal(false);

  private questionClock = new QuestionClock();
  private deadline: number | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private tickNow: (() => void) | null = null;
  private windowTimer: ReturnType<typeof setInterval> | null = null;
  private listenRun = 0;
  private interacted = false;
  /** Annonces déjà faites pendant cette visite : un nouvel essai après une erreur audio ne les rejoue pas. */
  private announced = new Set<number>();
  private skipDirectionNow: (() => void) | null = null;
  private keepButton = viewChild<ElementRef<HTMLButtonElement>>('keep');
  private paletteBtn = viewChild<ElementRef<HTMLButtonElement>>('paletteBtn');
  private injector = inject(Injector);

  items = computed(() => this.attempt()?.items ?? []);
  /** Quitter ramène là d'où l'on vient : la leçon, ou l'espace de la séance (Pratiquer, Se tester, Profil). */
  quitPath = computed(() => {
    const a = this.attempt();
    if (!a) return '/toeic';
    return (a.kind === 'lesson' || a.kind === 'check') && a.ref ? `/toeic/lecon/${a.ref}` : SPACE_PATH[spaceOf(a.kind)];
  });
  item = computed<ItemView | undefined>(() => this.items()[this.set()]);
  readingStart = computed(() => firstReadingSet(this.items()));
  /** Séance qui se déroule comme l'examen : annonces parlées au Listening, consignes imprimées au Reading. */
  announcedKind = computed(() => {
    const a = this.attempt();
    return !!a && !a.feedback && ANNOUNCED_KINDS.includes(a.kind);
  });
  directionList = signal<Direction[]>([]);
  /** Annonce en cours au Listening (null : on écoute les questions). */
  direction = signal<Direction | null>(null);
  /** Consignes imprimées en tête de la partie affichée au Reading (et de la section, à son premier ensemble). */
  printed = computed<Direction[]>(() => {
    const a = this.attempt();
    const it = this.item();
    const i = this.set();
    if (!a || !it || !this.announcedKind() || this.stage() !== 'work' || it.part < 5) return [];
    if (i > 0 && this.items()[i - 1].part === it.part) return [];
    const list: Direction[] = [];
    // La consigne de section annonce trois parties : un test ciblé qui n'en contient qu'une ou deux s'en passe.
    const targeted = a.kind === 'mini' ? targetedParts(a.ref) : null;
    if (i === this.readingStart() && (!targeted || [5, 6, 7].every(p => targeted.includes(p)))) {
      const timed = a.timed && a.readingSeconds;
      const d = this.findDirection(timed ? DIRECTION.readingTimed : DIRECTION.readingUntimed);
      if (d) list.push({ ...d, text: d.text.replace('{minutes}', String(Math.round((a.readingSeconds ?? 0) / 60))) });
    }
    const part = this.findDirection(it.part);
    if (part) list.push(part);
    return list;
  });
  hasReading = computed(() => this.readingStart() < this.items().length);
  allSlots = computed(() => slots({ items: this.items() }));
  numberOf = computed(() => {
    const first: number[] = [];
    for (const s of this.allSlots()) first[s.set] ??= s.number;
    return first;
  });
  mode = computed(() => {
    const a = this.attempt();
    return a ? modeOf(a.kind) : 'practice';
  });
  /** Ce sur quoi porte la séance, à côté du mode (partie ou notion d'un entraînement…), sans le répéter. */
  focus = computed(() => {
    const a = this.attempt();
    return a ? focusLabel(this.i18n, a.kind, a.ref, a.items.map(i => i.part)) : null;
  });
  answeredCount = computed(() => Object.values(this.answers()).filter(x => x.choice !== null).length);
  flaggedCount = computed(() => Object.values(this.answers()).filter(x => x.flagged).length);
  unansweredCount = computed(() => (this.attempt()?.questions ?? 0) - this.answeredCount());
  setComplete = computed(() => {
    const it = this.item();
    return !!it && it.questions.every(q => this.answers()[answerKey(it.id, q.index)]?.choice != null);
  });
  /** En évaluation, une fois l'écoute close, on ne revient plus sur ses questions. */
  minSet = computed(() => {
    const a = this.attempt();
    return a && !a.feedback && this.readingStart() < this.items().length ? this.readingStart() : 0;
  });

  async ngOnInit() {
    scrollTop();
    const id = this.route.snapshot.paramMap.get('id')!;
    try {
      const attempt = await this.api.attempt(id);
      if (attempt.submitted) { this.router.navigate(['/toeic/resultat', id], { replaceUrl: true }); return; }
      this.load(attempt);
      if (this.announcedKind()) this.loadDirections();
    } catch (e) {
      this.error.set(apiError(e));
      this.stage.set('error');
    }
  }

  ngOnDestroy() {
    this.listenRun++;
    this.skipDirectionNow = null;
    this.audio.stop();
    this.stopTimers();
  }

  /** Textes des annonces. Sans eux (réseau), la séance se déroule simplement sans annonces. */
  private async loadDirections() {
    try { this.directionList.set(await this.api.directions()); } catch { /* pas d'annonces */ }
  }

  private load(attempt: AttemptView) {
    this.attempt.set(attempt);
    this.answers.set(Object.fromEntries(attempt.answers.map(x => [answerKey(x.itemId, x.question), x])));
    const heard = lastHeard(attempt, readHeard(attempt.id));
    this.heardIndex.set(heard);
    const resume = resumeSet(attempt, heard);
    if (attempt.feedback) {
      this.show(resume);
      this.stage.set('work');
      return;
    }
    if (attempt.phase === 'listening' && this.readingStart() > 0) {
      this.set.set(Math.min(resume, this.readingStart() - 1));
      this.stage.set(resume >= this.readingStart() ? 'break' : 'intro');
      return;
    }
    this.show(resume);
    this.stage.set('work');
    this.startTimer(attempt.readingRemaining);
  }

  // ---------- Écoute cadencée (évaluation) ----------

  beginListening() {
    this.interacted = true;
    const start = Math.min(this.heardIndex() + 1, this.readingStart());
    if (start >= this.readingStart()) { this.stage.set('break'); return; }
    this.set.set(start);
    this.stage.set('listen');
    this.playListening();
  }

  async playListening() {
    const run = ++this.listenRun;
    this.clearWindow();
    const index = this.set();
    const it = this.items()[index];
    this.listenState.set('loading');
    const before = this.directionsBefore(index);
    if (before.length) this.audio.prefetch(it);
    for (const n of before) {
      await this.announceDirection(n);
      if (run !== this.listenRun) return;
    }
    const next = this.items()[index + 1];
    if (next && next.part <= 4) this.audio.prefetch(next);
    writeHeard(this.attempt()!.id, index);
    this.heardIndex.set(index);
    this.questionClock.start();
    const done = await this.audio.play(it);
    if (run !== this.listenRun) return;
    if (!done) { this.listenState.set('error'); return; }
    this.listenState.set('answer');
    this.countdown.set(answerWindow(it.part));
    this.windowTimer = setInterval(() => {
      this.countdown.update(n => n - 1);
      if (this.countdown() <= 0) this.nextListening();
    }, 1000);
  }

  nextListening() {
    this.listenRun++;
    this.audio.stop();
    this.clearWindow();
    const next = this.set() + 1;
    if (next >= this.readingStart()) {
      writeHeard(this.attempt()!.id, this.readingStart() - 1);
      this.endListening();
      return;
    }
    this.set.set(next);
    this.playListening();
  }

  /** Fin du Listening : on l'annonce (l'annonce dit que le Reading commence par la Part 5), puis la pause. */
  private async endListening() {
    const run = ++this.listenRun;
    const end = DIRECTION.listeningEnd;
    if (this.announcedKind() && this.items()[this.readingStart()]?.part === 5 && !this.announced.has(end) && this.findDirection(end)) {
      await this.announceDirection(end);
      if (run !== this.listenRun) return;
    }
    this.stage.set('break');
  }

  // ---------- Annonces (comme le jour de l'examen) ----------

  /** Annonces à faire avant l'ensemble d'écoute n° index : début du Listening, puis début de chaque partie. */
  private directionsBefore(index: number): number[] {
    if (!this.announcedKind() || !this.directionList().length) return [];
    const items = this.items();
    const it = items[index];
    const list: number[] = [];
    // L'annonce d'ouverture décrit les quatre parties : on ne la fait que si la séance les contient toutes.
    const listening = new Set(items.slice(0, this.readingStart()).map(x => x.part));
    if (index === 0 && [1, 2, 3, 4].every(p => listening.has(p))) list.push(DIRECTION.listeningStart);
    if (index === 0 || items[index - 1].part !== it.part) list.push(it.part);
    return list.filter(n => !this.announced.has(n) && this.findDirection(n)?.spoken);
  }

  /**
   * Joue une annonce en affichant son texte. Elle se passe d'un clic ; si elle ne peut pas être lue (pas de voix),
   * le texte reste affiché jusqu'au clic sur « Commencer ».
   */
  private async announceDirection(n: number) {
    const d = this.findDirection(n);
    if (!d) return;
    const run = this.listenRun;
    this.announced.add(n);
    this.direction.set(d);
    this.announce.set(this.directionTitle(n));
    let skip!: () => void;
    const skipped = new Promise<true>(resolve => (skip = () => resolve(true)));
    this.skipDirectionNow = skip;
    const played = await Promise.race([this.audio.playDirections(n), skipped]);
    if (!played && run === this.listenRun) await skipped;
    this.skipDirectionNow = null;
    this.audio.stop();
    this.direction.set(null);
  }

  skipDirection() {
    this.interacted = true;
    this.skipDirectionNow?.();
  }

  directionTitle(n: number): string {
    if (n === DIRECTION.listeningStart) return this.i18n.t('toeic.directions.listeningStart');
    if (n === DIRECTION.listeningEnd) return this.i18n.t('toeic.directions.listeningEnd');
    if (n === DIRECTION.readingTimed || n === DIRECTION.readingUntimed) return this.i18n.t('toeic.directions.readingStart');
    return `Part ${n} · ${this.i18n.t(partName(n))}`;
  }

  private findDirection(n: number) {
    return this.directionList().find(d => d.number === n) ?? null;
  }

  async beginReading() {
    const a = this.attempt()!;
    this.busy.set(true);
    try {
      const updated = await this.api.startReading(a.id);
      this.attempt.set(updated);
      if (!this.hasReading()) { await this.submit(); return; }
      this.show(this.readingStart());
      this.stage.set('work');
      this.startTimer(updated.readingRemaining);
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.busy.set(false);
    }
  }

  // ---------- Réponses ----------

  async choose(it: ItemView, e: { question: number; choice: number }) {
    const a = this.attempt()!;
    this.interacted = true;
    const k = answerKey(it.id, e.question);
    const previous = this.answers()[k];
    if (a.feedback && previous?.reveal) return; // déjà corrigée
    const seconds = this.questionClock.record(k, previous?.seconds ?? 0);
    const flagged = previous?.flagged ?? false;
    this.answers.update(m => ({ ...m, [k]: { ...previous, itemId: it.id, question: e.question, choice: e.choice, flagged, seconds } }));
    this.error.set(null);
    try {
      const saved = await this.api.answer(a.id, { itemId: it.id, question: e.question, choice: e.choice, seconds, flagged });
      this.answers.update(m => ({ ...m, [k]: saved }));
      if (a.feedback && saved.correct != null) this.announce.set(this.i18n.t(saved.correct ? 'toeic.item.right' : 'toeic.session.announceWrong'));
    } catch (err) {
      this.answers.update(m => ({ ...m, [k]: previous }));
      this.onAnswerError(err);
    }
  }

  async flag(it: ItemView, e: { question: number; flagged: boolean }) {
    const a = this.attempt()!;
    const k = answerKey(it.id, e.question);
    const previous = this.answers()[k];
    const choice = previous?.choice ?? null;
    const seconds = previous?.seconds ?? 0;
    this.answers.update(m => ({ ...m, [k]: { ...previous, itemId: it.id, question: e.question, choice, flagged: e.flagged, seconds } }));
    try {
      const saved = await this.api.answer(a.id, { itemId: it.id, question: e.question, choice, seconds, flagged: e.flagged });
      this.answers.update(m => ({ ...m, [k]: saved }));
    } catch (err) {
      this.answers.update(m => ({ ...m, [k]: previous }));
      this.onAnswerError(err);
    }
  }

  private onAnswerError(err: unknown) {
    const code = (err as { error?: { code?: string } })?.error?.code;
    if (code === 'time_up') { this.submit(true); return; }
    if (code === 'listening_closed') {
      this.show(this.readingStart());
      this.stage.set('work');
    }
    this.error.set(apiError(err));
  }

  listeningLocked(it: ItemView) {
    const a = this.attempt();
    return !!a && !a.feedback && this.stage() === 'work' && it.part <= 4;
  }

  // ---------- Navigation ----------

  go(index: number) {
    const a = this.attempt();
    if (!a || index < this.minSet() || index >= a.items.length) return;
    this.audio.stop();
    this.show(index);
    // Formatif : l'audio de l'ensemble suivant se lance après un clic (geste de l'utilisateur).
    if (a.feedback && this.interacted && this.items()[index].part <= 4) this.audio.play(this.items()[index]);
    globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  private show(index: number) {
    this.set.set(Math.max(0, Math.min(index, this.items().length - 1)));
    this.questionClock.start();
    this.error.set(null);
  }

  paletteLabel(n: number, k: string) {
    const x = this.answers()[k];
    const state = x?.choice != null ? this.i18n.t('toeic.session.legendDone') : this.i18n.t('toeic.session.legendOpen');
    return `${this.i18n.t('toeic.session.questionN', { n })} — ${state}${x?.flagged ? ` · ${this.i18n.t('toeic.session.legendFlag')}` : ''}`;
  }

  /** Palette en panneau (mobile) : le focus y entre à l'ouverture et revient au bouton à la fermeture. */
  togglePalette() {
    if (this.paletteOpen()) { this.closePalette(); return; }
    this.paletteOpen.set(true);
    afterNextRender(() => (document.querySelector<HTMLElement>('.tx-palette.open .here') ?? document.querySelector<HTMLElement>('.tx-palette.open button:not([disabled])'))?.focus(),
      { injector: this.injector });
  }

  private closePalette() {
    this.paletteOpen.set(false);
    this.paletteBtn()?.nativeElement.focus();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && this.confirmOpen()) { this.confirmOpen.set(false); return; }
    if (e.key === 'Escape' && this.paletteOpen()) { this.closePalette(); return; }
    if (this.confirmOpen() || (this.stage() !== 'work' && this.stage() !== 'listen')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
    const it = this.item();
    if (!it || this.direction()) return;
    const choice = 'abcd'.indexOf(e.key.toLowerCase());
    if (choice >= 0 && it.questions.length === 1 && choice < it.questions[0].optionCount && !this.listeningLocked(it)) {
      e.preventDefault();
      this.choose(it, { question: it.questions[0].index, choice });
    }
  }

  // ---------- Chrono et remise ----------

  private startTimer(seconds: number | null) {
    if (this.ticker) clearInterval(this.ticker);
    if (seconds === null) { this.remaining.set(null); return; }
    this.deadline = Date.now() + seconds * 1000;
    // Seuils annoncés une fois, dès qu'ils sont franchis (un onglet en arrière-plan peut sauter des secondes).
    const marks = [300, 60].filter(m => seconds > m);
    const tick = () => {
      const left = Math.max(0, Math.ceil((this.deadline! - Date.now()) / 1000));
      const crossed = marks.filter(m => left <= m);
      if (crossed.length) {
        marks.splice(0, marks.length, ...marks.filter(m => left > m));
        if (left > 0) this.announce.set(this.i18n.t('toeic.session.timeLeft', { time: clock(left) }));
      }
      this.remaining.set(left);
      if (left <= 0) this.submit(true);
    };
    this.tickNow = tick;
    tick();
    this.ticker = setInterval(tick, 1000);
  }

  /** Retour sur l'onglet : le navigateur ralentit les minuteurs en arrière-plan, on recalcule tout de suite. */
  @HostListener('document:visibilitychange')
  onVisibility() {
    if (!document.hidden && this.ticker) this.tickNow?.();
  }

  askSubmit() {
    if (this.attempt()?.feedback && this.unansweredCount() === 0) { this.submit(); return; }
    this.confirmOpen.set(true);
    setTimeout(() => this.keepButton()?.nativeElement.focus());
  }

  async submit(timeUp = false) {
    if (this.busy() && !timeUp) return;
    const a = this.attempt();
    if (!a) return;
    this.busy.set(true);
    this.stopTimers();
    this.audio.stop();
    try {
      await this.api.submit(a.id);
      clearHeard(a.id);
      this.router.navigate(['/toeic/resultat', a.id], { queryParams: timeUp ? { temps: 'fini' } : undefined });
    } catch (e) {
      this.error.set(apiError(e));
      this.confirmOpen.set(false);
      this.busy.set(false);
    }
  }

  private clearWindow() {
    if (this.windowTimer) clearInterval(this.windowTimer);
    this.windowTimer = null;
  }

  private stopTimers() {
    this.clearWindow();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }
}

function readHeard(id: string): number {
  try { return Number(localStorage.getItem(heardKey(id)) ?? -1); } catch { return -1; }
}
function writeHeard(id: string, index: number) {
  try { localStorage.setItem(heardKey(id), String(index)); } catch { /* stockage indisponible */ }
}
function clearHeard(id: string) {
  try { localStorage.removeItem(heardKey(id)); } catch { /* stockage indisponible */ }
}
