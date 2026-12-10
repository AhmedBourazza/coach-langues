import { CreditsService } from './credits';
import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Correction, apiError } from './models';
import { floatToPcm16, pcm16ToFloat, resample, rms } from './pcm';
import { I18n } from './i18n';
import { LOCALES, pickVoice } from './speech.service';

/** Bilan oral d'un appel. */
export interface CallReport {
  seconds: number;
  speakingSeconds: number;
  learnerWords: number;
  wordsPerMinute: number | null;
  wordsPerTurn: number | null;
  fillers: number;
  talkShare: number | null;
  /** Phrases dites, phrases relues au stylo rouge (les très courtes ne le sont pas), relues sans faute. */
  sentences: number;
  reviewed: number;
  clean: number;
  /** Toutes les fautes relevées ; les trois premières, à redire, dans « mistakes ». */
  mistakesTotal: number;
  mistakes: { said: string; better: string; correction: Correction }[];
}

const FILLERS = /^(euh+|heu+|hum+|hmm+|um+|uh+|er+|erm+|ehm+|bah|ben|eh)$/;
const wordCount = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

export type CallState = 'idle' | 'connecting' | 'live' | 'ended' | 'error';

/**
 * Qui a la parole, d'après les vrais signaux de l'appel : le micro (voix de l'apprenant), les messages du serveur
 * (le partenaire prépare / rend la parole) et la lecture de la voix du partenaire dans le navigateur.
 * - partner-thinking : le partenaire prépare sa réplique (l'apprenant peut encore compléter sa phrase) ;
 * - partner-speaking : sa voix est en cours (micro en pause : il ne peut pas être interrompu) ;
 * - your-turn / you-speaking / you-pausing : la parole est à l'apprenant (silence, voix, pause avant la réponse) ;
 * - muted : à l'apprenant, mais son micro est coupé ;
 * - closing : l'appel se termine (raccroché ou limite atteinte), les dernières corrections arrivent.
 */
export type TurnPhase =
  'connecting' | 'partner-thinking' | 'partner-speaking' | 'your-turn' | 'you-speaking' | 'you-pausing' | 'muted' | 'closing';

/** État de correction d'une phrase de l'apprenant pendant l'appel. */
export type LineReview =
  | { state: 'checking' }
  | { state: 'fixed'; first: Correction; count: number }
  | { state: 'clean' }
  | { state: 'none' };

/** Une réplique du fil de l'appel. */
export interface CallLine { key: string; who: 'partner' | 'learner'; text: string; review: LineReview }

interface CallTicket { ticket: string; maxSeconds: number; secondsLeftToday: number; socketUrl?: string | null }

/** Messages JSON envoyés par l'API pendant l'appel. */
type ServerMessage =
  | { type: 'ready'; maxSeconds: number; patienceMs?: number }
  | { type: 'thinking' }
  | { type: 'listening' }
  | { type: 'caption'; who: 'learner' | 'partner'; text: string }
  | { type: 'interrupted' }
  | { type: 'say'; text: string; lang: string }
  | { type: 'turn'; learner: string; partner: string; learnerMessageId: string | null; checking?: boolean }
  | { type: 'correction'; messageId: string; corrections: Correction[]; natural?: string | null; skipped?: boolean }
  | { type: 'closing' }
  | { type: 'ended'; reason: 'hangup' | 'time' | 'service' | 'credits'; seconds: number }
  | { type: 'error'; message: string; code?: string };

const MIC_RATE = 16000;     // attendu par le modèle
const CHUNK_SAMPLES = 1600; // 100 ms de micro par envoi
/** Niveau du micro (0 à 1) au-dessus duquel l'apprenant parle (même seuil que la détection du serveur). */
const VOICE_LEVEL = 0.08;
/** Envois consécutifs au-dessus du seuil avant de compter une prise de parole (un clic ou un souffle ne suffit pas). */
const VOICE_CHUNKS = 2;
/** Silence après lequel la voix de l'apprenant est considérée comme en pause (entre deux mots, elle continue). */
const VOICE_HANG_MS = 250;
/** Marge après la voix du partenaire avant de rouvrir le micro (fin de l'écho dans la pièce). */
const SETTLE_MS = 300;
/** Filets de sécurité si un message du serveur se perd : la parole ne reste jamais bloquée d'un côté. */
const FLOOR_RELEASE_MS = 5000;
const THINKING_RELEASE_MS = 15000;
const EXPECTED_RELEASE_MS = 8000;
/** Fin d'appel sans réponse du serveur : raccroché simple, ou en attendant les dernières corrections (le serveur attend 8 s au plus). */
const HANGUP_GRACE_MS = 4000;
const CLOSING_GRACE_MS = 12000;
const CONSENT_KEY = 'coach.callConsent';

/**
 * Un appel vocal en direct avec le partenaire de scène :
 * micro → API (PCM 16 kHz), voix du partenaire ← API (PCM 24 kHz), sous-titres et corrections en JSON.
 */
@Injectable({ providedIn: 'root' })
export class CallService {
  private http = inject(HttpClient);
  private zone = inject(NgZone);
  private i18n = inject(I18n);
  private credits = inject(CreditsService);

  readonly state = signal<CallState>('idle');
  readonly seconds = signal(0);
  readonly maxSeconds = signal(0);
  readonly muted = signal(false);
  readonly level = signal(0);
  /** Voix du partenaire en cours de lecture dans le navigateur. */
  readonly partnerSpeaking = signal(false);
  /** Niveau de la voix du partenaire (0 à 1), mesuré sur ce qui est joué. */
  readonly partnerLevel = signal(0);
  /** Voix du navigateur (aucune voix du serveur) : son niveau ne se mesure pas. */
  readonly partnerSynthetic = signal(false);
  /** Silence attendu par le partenaire avant de répondre (selon le niveau de l'apprenant). */
  readonly patienceMs = signal(1000);
  /** Début de la pause en cours de l'apprenant (relance l'anneau de patience). */
  readonly pauseKey = signal(0);
  /** Voix de l'apprenant détectée sur le micro. */
  readonly learnerVoice = signal(false);
  readonly learnerCaption = signal('');
  /** L'appel se termine : micro coupé, les dernières phrases finissent d'être corrigées avant le bilan. */
  readonly closing = signal(false);
  readonly partnerCaption = signal('');
  readonly error = signal<string | null>(null);
  readonly endReason = signal<string | null>(null);

  // Mesures pour le bilan oral.
  private readonly speakingMs = signal(0);
  private readonly turns = signal<{ learner: string; partner: string; id: string | null; checking: boolean }[]>([]);
  private readonly fixes = signal<Record<string, { corrections: Correction[]; natural?: string | null; skipped?: boolean }>>({});

  // Tour de parole (voir TurnPhase).
  /** Le partenaire a la parole : de « thinking » (ou de sa première voix) jusqu'à « listening ». */
  private readonly partnerFloor = signal(false);
  /** Pendant ce tour, sa voix a commencé (sinon il prépare encore sa réplique). */
  private readonly partnerStarted = signal(false);
  /** Sa voix vient de finir : court délai avant de rendre le micro. */
  private readonly settling = signal(false);
  /** L'apprenant a parlé depuis que la parole lui est revenue. */
  private readonly learnerSpoke = signal(false);
  /** Sa pause a duré le silence prévu : la réponse du partenaire est attendue. */
  private readonly replyExpected = signal(false);
  private loudChunks = 0;
  private lastLoud = 0;
  private timers: Record<'settle' | 'floor' | 'thinking' | 'pause' | 'expected' | 'end', ReturnType<typeof setTimeout> | undefined> =
    { settle: undefined, floor: undefined, thinking: undefined, pause: undefined, expected: undefined, end: undefined };

  readonly phase = computed<TurnPhase>(() => {
    if (this.state() !== 'live') return 'connecting';
    if (this.closing()) return 'closing';
    if (this.partnerSpeaking() || this.settling() || (this.partnerFloor() && this.partnerStarted())) return 'partner-speaking';
    if (this.learnerVoice() && !this.muted()) return 'you-speaking';
    if (this.partnerFloor() || this.replyExpected()) return 'partner-thinking';
    if (this.muted()) return 'muted';
    return this.learnerSpoke() ? 'you-pausing' : 'your-turn';
  });

  /** Pendant que le partenaire parle, le micro n'envoie rien : il ne peut pas être interrompu. */
  readonly micPaused = computed(() => this.phase() === 'partner-speaking');

  /** Fil de l'appel : chaque échange terminé, la phrase de l'apprenant avec l'état de sa correction. */
  readonly lines = computed<CallLine[]>(() => this.turns().flatMap((t, i) => {
    const out: CallLine[] = [];
    if (t.learner) out.push({ key: `l${i}`, who: 'learner', text: t.learner, review: this.reviewOf(t) });
    if (t.partner) out.push({ key: `p${i}`, who: 'partner', text: t.partner, review: { state: 'none' } });
    return out;
  }));

  /** Fautes repérées pendant l'appel (détaillées dans le bilan). */
  readonly liveMistakes = computed(() =>
    Object.values(this.fixes()).reduce((n, f) => n + f.corrections.filter(c => c.kind !== 'suggestion').length, 0));

  readonly report = computed<CallReport>(() => {
    const turns = this.turns().filter(t => t.learner.trim());
    const learnerWords = turns.reduce((n, t) => n + wordCount(t.learner), 0);
    const partnerWords = this.turns().reduce((n, t) => n + wordCount(t.partner), 0);
    const speakingSeconds = Math.round(this.speakingMs() / 1000);
    const fillers = turns.reduce((n, t) => n + t.learner.toLocaleLowerCase().split(/[\s,.!?…]+/).filter(w => FILLERS.test(w)).length, 0);
    const reviewed = turns.map(t => (t.id ? this.fixes()[t.id] : undefined)).filter(f => f && !f.skipped);
    const allMistakes = turns.flatMap(t => {
      const fix = t.id ? this.fixes()[t.id] : undefined;
      if (!fix) return [];
      const better = fix.natural || fix.corrections.reduce((l, c) => (c.original && c.corrected && l.includes(c.original) ? l.replace(c.original, c.corrected) : l), t.learner);
      return fix.corrections.filter(c => c.kind !== 'suggestion').map(correction => ({ said: t.learner, better, correction }));
    });
    return {
      seconds: this.seconds(),
      speakingSeconds,
      learnerWords,
      wordsPerMinute: speakingSeconds >= 5 ? Math.round(learnerWords / (speakingSeconds / 60)) : null,
      wordsPerTurn: turns.length ? Math.round(learnerWords / turns.length) : null,
      fillers,
      talkShare: learnerWords + partnerWords ? Math.round(100 * learnerWords / (learnerWords + partnerWords)) : null,
      sentences: turns.length,
      reviewed: reviewed.length,
      clean: reviewed.filter(f => !f!.corrections.some(c => c.kind !== 'suggestion')).length,
      mistakesTotal: allMistakes.length,
      mistakes: allMistakes.slice(0, 3),
    };
  });

  /** Appelés à chaque échange terminé et à chaque correction reçue. */
  onTurn: (t: { learner: string; partner: string; learnerMessageId: string | null }) => void = () => {};
  onCorrection: (messageId: string, corrections: Correction[], natural?: string | null) => void = () => {};
  onEnded: () => void = () => {};

  readonly supported =
    typeof WebSocket !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia &&
    typeof AudioWorkletNode !== 'undefined';

  private ws: WebSocket | null = null;
  private mic: MediaStream | null = null;
  private inCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private pending: Float32Array[] = [];
  private pendingLength = 0;
  private playHead = 0;
  private sources: AudioBufferSourceNode[] = [];
  private analyser: AnalyserNode | null = null;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  /** Phrases lues par la voix du navigateur (aucune voix du serveur disponible) : en attente ou en cours. */
  private spoken = 0;
  private sayTimers: ReturnType<typeof setTimeout>[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  hasConsent() {
    try { return localStorage.getItem(CONSENT_KEY) === '1'; } catch { return false; }
  }

  giveConsent() {
    try { localStorage.setItem(CONSENT_KEY, '1'); } catch { /* stockage indisponible */ }
  }

  async start(sessionId: string) {
    if (this.state() === 'connecting' || this.state() === 'live') return;
    this.reset();
    this.state.set('connecting');
    try {
      const ticket = await firstValueFrom(this.http.post<CallTicket>(`/api/sessions/${sessionId}/call`, {}));
      this.maxSeconds.set(ticket.maxSeconds);
      await this.openMicrophone();
      this.outCtx = new AudioContext();
      this.openSocket(ticket.ticket, ticket.socketUrl);
    } catch (e) {
      this.fail(e instanceof DOMException && e.name === 'NotAllowedError'
        ? this.i18n.t('call.err.micDenied')
        : e instanceof DOMException && e.name === 'NotFoundError' ? this.i18n.t('call.err.noMic')
        : apiError(e, this.i18n.t('call.err.start')));
    }
  }

  /** Demande au partenaire de répéter, ou de parler plus lentement (quand la parole est à l'apprenant). */
  ask(request: 'repeat' | 'slower') {
    if (this.state() !== 'live' || this.closing() || this.ws?.readyState !== WebSocket.OPEN || this.micPaused()) return;
    this.ws.send(JSON.stringify({ type: request }));
    this.takeFloor(); // la consigne déclenche une réplique : le partenaire la prépare
  }

  hangUp() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'hangup' }));
    this.beginClosing(HANGUP_GRACE_MS);
  }

  /**
   * L'appel se termine : le micro se coupe et le chrono s'arrête. L'API confirme par « ended » (après les dernières
   * corrections) ; filet de sécurité si elle ne répond plus.
   */
  private beginClosing(graceMs: number) {
    this.closing.set(true);
    this.stopMicrophone();
    this.level.set(0);
    this.learnerVoice.set(false);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.timers.end);
    this.timers.end = setTimeout(() => this.zone.run(() => {
      if (this.state() === 'live' || this.state() === 'connecting') this.finish('hangup');
    }), graceMs);
  }

  toggleMute() {
    this.muted.update(m => !m);
    this.mic?.getAudioTracks().forEach(t => (t.enabled = !this.muted()));
  }

  private async openMicrophone() {
    this.mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    // Contexte à la fréquence native (exigé par certains navigateurs), rééchantillonné ensuite à 16 kHz.
    this.inCtx = new AudioContext();
    await this.inCtx.audioWorklet.addModule('audio/mic-capture.worklet.js');
    const source = this.inCtx.createMediaStreamSource(this.mic);
    const node = new AudioWorkletNode(this.inCtx, 'mic-capture');
    const rate = this.inCtx.sampleRate;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => this.onMicBlock(resample(e.data, rate, MIC_RATE));
    source.connect(node);
  }

  private onMicBlock(block: Float32Array) {
    if (this.ws?.readyState !== WebSocket.OPEN || this.state() !== 'live') return;
    if (this.muted() || this.micPaused()) {
      // Rien n'est envoyé : ni pendant que le partenaire parle (ni écho, ni coupure), ni micro coupé.
      this.pending = [];
      this.pendingLength = 0;
      this.loudChunks = 0;
      if (this.level() || this.learnerVoice()) this.zone.run(() => { this.level.set(0); this.learnerVoice.set(false); });
      return;
    }
    this.pending.push(block);
    this.pendingLength += block.length;
    if (this.pendingLength < CHUNK_SAMPLES) return;

    const chunk = new Float32Array(this.pendingLength);
    let offset = 0;
    for (const b of this.pending) { chunk.set(b, offset); offset += b.length; }
    this.pending = [];
    this.pendingLength = 0;
    const level = Math.min(1, rms(chunk) * 4);
    this.ws.send(floatToPcm16(chunk));
    this.zone.run(() => {
      this.level.set(level);
      this.trackVoice(level, chunk.length / MIC_RATE * 1000);
    });
  }

  /**
   * Voix de l'apprenant sur le micro : prise de parole, puis pause. Après le silence prévu par son niveau, la réponse
   * du partenaire est attendue (le serveur le confirme par « thinking », ou rend la parole par « listening »).
   */
  private trackVoice(level: number, ms: number) {
    const now = Date.now();
    if (level > VOICE_LEVEL) {
      this.speakingMs.update(t => t + ms); // temps de parole, pour le bilan
      this.lastLoud = now;
      if (++this.loudChunks < VOICE_CHUNKS) return;
      clearTimeout(this.timers.pause);
      clearTimeout(this.timers.expected);
      this.learnerVoice.set(true);
      this.learnerSpoke.set(true);
      this.replyExpected.set(false);
      return;
    }
    this.loudChunks = 0;
    if (!this.learnerVoice() || now - this.lastLoud < VOICE_HANG_MS) return;
    this.learnerVoice.set(false);
    this.pauseKey.set(now);
    const left = Math.max(0, this.patienceMs() - (now - this.lastLoud));
    this.timers.pause = setTimeout(() => this.zone.run(() => {
      if (this.learnerVoice() || this.partnerFloor()) return;
      this.replyExpected.set(true);
      this.timers.expected = setTimeout(() => this.zone.run(() => {
        // Aucune réponse (bruit pris pour de la parole) : la parole reste à l'apprenant.
        if (!this.replyExpected() || this.partnerFloor()) return;
        this.replyExpected.set(false);
        this.learnerSpoke.set(false);
      }), EXPECTED_RELEASE_MS);
    }), left);
  }

  /** Le partenaire prend la parole : il prépare sa réplique. */
  private takeFloor() {
    this.partnerFloor.set(true);
    this.partnerStarted.set(false);
    this.replyExpected.set(false);
    this.learnerSpoke.set(false);
    clearTimeout(this.timers.pause);
    clearTimeout(this.timers.expected);
    clearTimeout(this.timers.thinking);
    this.timers.thinking = setTimeout(() => this.zone.run(() => {
      if (this.partnerFloor() && !this.partnerStarted() && !this.partnerSpeaking()) this.releaseFloor();
    }), THINKING_RELEASE_MS);
  }

  /** Sa voix arrive : il parle (le micro reste en pause jusqu'à la fin de la lecture). */
  private partnerVoiceStarts() {
    if (!this.partnerFloor()) this.takeFloor();
    this.partnerStarted.set(true);
    this.settling.set(false);
    clearTimeout(this.timers.settle);
    clearTimeout(this.timers.floor);
    clearTimeout(this.timers.thinking);
  }

  /** Le partenaire rend la parole (sa voix peut encore finir de se lire). */
  private releaseFloor() {
    this.partnerFloor.set(false);
    this.replyExpected.set(false);
    if (!this.learnerVoice()) this.learnerSpoke.set(false); // s'il a repris la parole, sa phrase continue
    clearTimeout(this.timers.floor);
    clearTimeout(this.timers.thinking);
  }

  /** Toute la voix reçue a été jouée. */
  private playbackDrained() {
    this.partnerSpeaking.set(false);
    this.partnerSynthetic.set(false);
    this.partnerLevel.set(0);
    this.settling.set(true);
    clearTimeout(this.timers.settle);
    this.timers.settle = setTimeout(() => this.zone.run(() => this.settling.set(false)), SETTLE_MS);
    // Si « listening » ne vient pas (message perdu), la parole revient quand même à l'apprenant.
    clearTimeout(this.timers.floor);
    this.timers.floor = setTimeout(() => this.zone.run(() => {
      if (this.partnerFloor() && !this.partnerSpeaking()) this.releaseFloor();
    }), FLOOR_RELEASE_MS);
  }

  private reviewOf(t: { id: string | null; checking: boolean }): LineReview {
    const fix = t.id ? this.fixes()[t.id] : undefined;
    if (!fix) return t.checking ? { state: 'checking' } : { state: 'none' };
    if (fix.skipped) return { state: 'none' };
    const errors = fix.corrections.filter(c => c.kind !== 'suggestion');
    return errors.length ? { state: 'fixed', first: errors[0], count: errors.length } : { state: 'clean' };
  }

  private openSocket(ticket: string, socketUrl?: string | null) {
    // Le site peut passer par un relais sans WebSocket : l'API indique alors où ouvrir l'appel.
    const base = socketUrl || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
    const ws = new WebSocket(`${base}/api/calls/ws?ticket=${encodeURIComponent(ticket)}&lang=${this.i18n.lang()}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onmessage = e => this.zone.run(() => {
      if (e.data instanceof ArrayBuffer) this.play(e.data);
      else this.onServerMessage(JSON.parse(e.data) as ServerMessage);
    });
    ws.onclose = () => this.zone.run(() => {
      if (this.state() === 'connecting') this.fail(this.i18n.t('call.err.retry'));
      else if (this.state() === 'live') this.finish('service');
    });
  }

  private onServerMessage(msg: ServerMessage) {
    switch (msg.type) {
      case 'ready':
        this.state.set('live');
        this.maxSeconds.set(msg.maxSeconds);
        if (msg.patienceMs) this.patienceMs.set(msg.patienceMs);
        this.timer = setInterval(() => this.zone.run(() => this.seconds.update(s => s + 1)), 1000);
        this.takeFloor(); // le partenaire parle en premier
        break;
      case 'thinking':
        this.takeFloor();
        break;
      case 'listening':
        this.releaseFloor();
        break;
      case 'caption':
        (msg.who === 'learner' ? this.learnerCaption : this.partnerCaption).set(msg.text);
        break;
      case 'interrupted':
        this.stopPlayback();
        this.releaseFloor();
        break;
      case 'say':
        this.say(msg.text, msg.lang);
        break;
      case 'turn':
        this.turns.update(t => [...t, { learner: msg.learner, partner: msg.partner, id: msg.learnerMessageId, checking: !!msg.checking }]);
        this.onTurn(msg);
        this.learnerCaption.set('');
        this.partnerCaption.set('');
        break;
      case 'correction':
        this.fixes.update(f => ({ ...f, [msg.messageId]: { corrections: msg.corrections, natural: msg.natural, skipped: msg.skipped } }));
        if (!msg.skipped) this.onCorrection(msg.messageId, msg.corrections, msg.natural);
        break;
      case 'closing':
        this.beginClosing(CLOSING_GRACE_MS);
        break;
      case 'ended':
        this.finish(msg.reason);
        break;
      case 'error':
        // Refus connus (appel déjà ouvert ailleurs, crédits, limite du site) : texte de l'interface, sinon celui du serveur.
        this.fail(msg.code === 'call_in_progress' ? this.i18n.t('call.err.inProgress')
          : msg.code === 'credits_exhausted' ? this.i18n.t('call.err.credits')
          : msg.code === 'global_quota' ? this.i18n.t('call.err.globalQuota')
          : msg.message);
        break;
    }
  }

  /** Joue un morceau de la voix du partenaire, à la suite du précédent. */
  private play(buffer: ArrayBuffer) {
    if (!this.outCtx) return;
    const samples = pcm16ToFloat(buffer);
    const audio = this.outCtx.createBuffer(1, samples.length, 24000);
    audio.getChannelData(0).set(samples);
    const src = this.outCtx.createBufferSource();
    src.buffer = audio;
    src.connect(this.voiceOutput(this.outCtx));
    const startAt = Math.max(this.outCtx.currentTime + 0.02, this.playHead);
    src.start(startAt);
    this.playHead = startAt + audio.duration;
    this.sources.push(src);
    this.partnerVoiceStarts();
    this.partnerSpeaking.set(true);
    src.onended = () => this.zone.run(() => {
      this.sources = this.sources.filter(s => s !== src);
      if (!this.sources.length && !this.spoken) this.playbackDrained();
    });
  }

  /** Sortie de la voix, mesurée au passage (niveau affiché pendant qu'il parle). */
  private voiceOutput(ctx: AudioContext): AudioNode {
    if (this.analyser) return this.analyser;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.connect(ctx.destination);
    this.analyser = analyser;
    const data = new Float32Array(analyser.fftSize);
    this.levelTimer = setInterval(() => {
      if (!this.partnerSpeaking() || this.partnerSynthetic()) return;
      analyser.getFloatTimeDomainData(data);
      const level = Math.min(1, rms(data) * 5);
      if (Math.abs(level - this.partnerLevel()) > 0.03) this.zone.run(() => this.partnerLevel.set(level));
    }, 80);
    return analyser;
  }

  /** Phrase sans voix du serveur : lue par la voix du navigateur, après ce qui est déjà en train d'être joué. */
  private say(text: string, lang: string) {
    const synth = globalThis.speechSynthesis;
    if (!synth) return; // sous-titre seul
    const utterance = new SpeechSynthesisUtterance(text);
    const locale = LOCALES[lang] ?? lang;
    utterance.lang = locale;
    const voice = pickVoice(synth.getVoices(), locale);
    if (voice) utterance.voice = voice;
    this.spoken++;
    this.partnerVoiceStarts();
    this.partnerSpeaking.set(true);
    if (!this.sources.length) this.partnerSynthetic.set(true);
    utterance.onend = utterance.onerror = () => this.zone.run(() => {
      this.spoken = Math.max(0, this.spoken - 1);
      if (!this.sources.length && !this.spoken) this.playbackDrained();
    });
    const wait = this.outCtx ? Math.max(0, this.playHead - this.outCtx.currentTime) * 1000 : 0;
    if (wait > 0) this.sayTimers.push(setTimeout(() => synth.speak(utterance), wait));
    else synth.speak(utterance);
  }

  /** L'apprenant coupe la parole : la voix en cours s'arrête immédiatement. */
  private stopPlayback() {
    this.sources.forEach(s => { try { s.stop(); } catch { /* déjà arrêté */ } });
    this.sources = [];
    this.playHead = 0;
    this.sayTimers.forEach(clearTimeout);
    this.sayTimers = [];
    if (this.spoken) globalThis.speechSynthesis?.cancel();
    this.spoken = 0;
    this.partnerSpeaking.set(false);
    this.partnerSynthetic.set(false);
    this.partnerLevel.set(0);
  }

  private finish(reason: string) {
    if (this.state() === 'ended') return;
    this.endReason.set(reason);
    this.state.set('ended');
    this.cleanup();
    this.credits.refreshSoon(); // la durée de l'appel vient d'être décomptée
    // Bilan enregistré pour le défi du jour et la progression : les dernières corrections sont arrivées avant « ended ».
    this.saveStats();
    this.onEnded();
  }

  private saveStats() {
    const r = this.report();
    if (r.seconds <= 0) return;
    this.http.post('/api/speaking/calls', {
      seconds: r.seconds, speakingSeconds: r.speakingSeconds, wordsPerMinute: r.wordsPerMinute,
      wordsPerTurn: r.wordsPerTurn, fillers: r.fillers, talkShare: r.talkShare, mistakes: r.mistakesTotal,
    }).subscribe({ error: () => { /* le bilan reste affiché même s'il n'est pas enregistré */ } });
  }

  private fail(message: string) {
    this.error.set(message);
    this.state.set('error');
    this.cleanup();
  }

  private stopMicrophone() {
    this.mic?.getTracks().forEach(t => t.stop());
    this.mic = null;
  }

  private cleanup() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.levelTimer) clearInterval(this.levelTimer);
    this.levelTimer = null;
    this.analyser = null;
    Object.values(this.timers).forEach(t => clearTimeout(t));
    this.stopMicrophone();
    this.stopPlayback();
    this.inCtx?.close().catch(() => {});
    this.outCtx?.close().catch(() => {});
    this.inCtx = this.outCtx = null;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close();
    this.ws = null;
    this.level.set(0);
    this.learnerVoice.set(false);
    this.partnerFloor.set(false);
    this.partnerStarted.set(false);
    this.settling.set(false);
    this.learnerSpoke.set(false);
    this.replyExpected.set(false);
    this.closing.set(false);
    this.loudChunks = 0;
  }

  private reset() {
    this.cleanup();
    this.seconds.set(0);
    this.speakingMs.set(0);
    this.turns.set([]);
    this.fixes.set({});
    this.muted.set(false);
    this.patienceMs.set(1000);
    this.error.set(null);
    this.endReason.set(null);
    this.learnerCaption.set('');
    this.partnerCaption.set('');
  }

  /** Remise à zéro de l'écran d'appel (après lecture du message de fin). */
  close() {
    this.reset();
    this.state.set('idle');
  }
}
