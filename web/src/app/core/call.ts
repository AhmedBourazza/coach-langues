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
  mistakes: { said: string; better: string; correction: Correction }[];
}

const FILLERS = /^(euh+|heu+|hum+|hmm+|um+|uh+|er+|erm+|ehm+|bah|ben|eh)$/;
const wordCount = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

export type CallState = 'idle' | 'connecting' | 'live' | 'ended' | 'error';

interface CallTicket { ticket: string; maxSeconds: number; secondsLeftToday: number }

/** Messages JSON envoyés par l'API pendant l'appel. */
type ServerMessage =
  | { type: 'ready'; maxSeconds: number }
  | { type: 'caption'; who: 'learner' | 'partner'; text: string }
  | { type: 'interrupted' }
  | { type: 'say'; text: string; lang: string }
  | { type: 'turn'; learner: string; partner: string; learnerMessageId: string | null }
  | { type: 'correction'; messageId: string; corrections: Correction[]; natural?: string | null }
  | { type: 'ended'; reason: 'hangup' | 'time' | 'service' | 'credits'; seconds: number }
  | { type: 'error'; message: string; code?: string };

const MIC_RATE = 16000;     // attendu par le modèle
/** Niveau du micro (0 à 1) au-dessus duquel l'apprenant coupe la parole au partenaire. */
const BARGE_IN_LEVEL = 0.15;
const CHUNK_SAMPLES = 1600; // 100 ms de micro par envoi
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
  readonly partnerSpeaking = signal(false);
  readonly learnerCaption = signal('');
  readonly partnerCaption = signal('');
  readonly error = signal<string | null>(null);
  readonly endReason = signal<string | null>(null);

  // Mesures pour le bilan oral.
  private readonly speakingMs = signal(0);
  private readonly turns = signal<{ learner: string; partner: string; id: string | null }[]>([]);
  private readonly fixes = signal<Record<string, { corrections: Correction[]; natural?: string | null }>>({});

  /** Fautes repérées pendant l'appel (affichées discrètement, détaillées dans le bilan). */
  readonly liveMistakes = computed(() =>
    Object.values(this.fixes()).reduce((n, f) => n + f.corrections.filter(c => c.kind !== 'suggestion').length, 0));
  readonly lastFix = signal<Correction | null>(null);

  readonly report = computed<CallReport>(() => {
    const turns = this.turns().filter(t => t.learner.trim());
    const learnerWords = turns.reduce((n, t) => n + wordCount(t.learner), 0);
    const partnerWords = this.turns().reduce((n, t) => n + wordCount(t.partner), 0);
    const speakingSeconds = Math.round(this.speakingMs() / 1000);
    const fillers = turns.reduce((n, t) => n + t.learner.toLocaleLowerCase().split(/[\s,.!?…]+/).filter(w => FILLERS.test(w)).length, 0);
    const mistakes = turns.flatMap(t => {
      const fix = t.id ? this.fixes()[t.id] : undefined;
      if (!fix) return [];
      const better = fix.natural || fix.corrections.reduce((l, c) => (c.original && l.includes(c.original) ? l.replace(c.original, c.corrected) : l), t.learner);
      return fix.corrections.filter(c => c.kind !== 'suggestion').map(correction => ({ said: t.learner, better, correction }));
    }).slice(0, 3);
    return {
      seconds: this.seconds(),
      speakingSeconds,
      learnerWords,
      wordsPerMinute: speakingSeconds >= 5 ? Math.round(learnerWords / (speakingSeconds / 60)) : null,
      wordsPerTurn: turns.length ? Math.round(learnerWords / turns.length) : null,
      fillers,
      talkShare: learnerWords + partnerWords ? Math.round(100 * learnerWords / (learnerWords + partnerWords)) : null,
      mistakes,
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
      this.openSocket(ticket.ticket);
    } catch (e) {
      this.fail(e instanceof DOMException && e.name === 'NotAllowedError'
        ? this.i18n.t('call.err.micDenied')
        : e instanceof DOMException && e.name === 'NotFoundError' ? this.i18n.t('call.err.noMic')
        : apiError(e, this.i18n.t('call.err.start')));
    }
  }

  /** Demande au partenaire de répéter, ou de parler plus lentement. */
  ask(request: 'repeat' | 'slower') {
    if (this.state() === 'live' && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: request }));
  }

  hangUp() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'hangup' }));
    this.stopMicrophone();
    // L'API confirme par un message « ended » ; filet de sécurité si elle ne répond plus.
    setTimeout(() => { if (this.state() === 'live' || this.state() === 'connecting') this.finish('hangup'); }, 4000);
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
    if (this.ws?.readyState !== WebSocket.OPEN || this.state() !== 'live' || this.muted()) return;
    this.pending.push(block);
    this.pendingLength += block.length;
    if (this.pendingLength < CHUNK_SAMPLES) return;

    const chunk = new Float32Array(this.pendingLength);
    let offset = 0;
    for (const b of this.pending) { chunk.set(b, offset); offset += b.length; }
    this.pending = [];
    this.pendingLength = 0;
    const level = Math.min(1, rms(chunk) * 4);
    // Pendant que le partenaire parle, le micro n'envoie que si l'apprenant lui coupe vraiment la parole :
    // l'audio envoyé est facturé, et l'écho de la voix du partenaire n'a rien à apprendre au modèle.
    if (!this.partnerSpeaking() || level > BARGE_IN_LEVEL) this.ws.send(floatToPcm16(chunk));
    this.zone.run(() => {
      this.level.set(level);
      // Temps de parole de l'apprenant : micro actif, au-dessus du bruit, pendant que le partenaire se tait.
      if (level > 0.08 && !this.partnerSpeaking() && !this.muted()) this.speakingMs.update(ms => ms + chunk.length / MIC_RATE * 1000);
    });
  }

  private openSocket(ticket: string) {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${scheme}://${location.host}/api/calls/ws?ticket=${encodeURIComponent(ticket)}&lang=${this.i18n.lang()}`);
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
        this.timer = setInterval(() => this.zone.run(() => this.seconds.update(s => s + 1)), 1000);
        break;
      case 'caption':
        (msg.who === 'learner' ? this.learnerCaption : this.partnerCaption).set(msg.text);
        break;
      case 'interrupted':
        this.stopPlayback();
        break;
      case 'say':
        this.say(msg.text, msg.lang);
        break;
      case 'turn':
        this.turns.update(t => [...t, { learner: msg.learner, partner: msg.partner, id: msg.learnerMessageId }]);
        this.onTurn(msg);
        this.learnerCaption.set('');
        break;
      case 'correction':
        this.fixes.update(f => ({ ...f, [msg.messageId]: { corrections: msg.corrections, natural: msg.natural } }));
        this.lastFix.set(msg.corrections.find(c => c.kind !== 'suggestion') ?? this.lastFix());
        this.onCorrection(msg.messageId, msg.corrections, msg.natural);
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
    src.connect(this.outCtx.destination);
    const startAt = Math.max(this.outCtx.currentTime + 0.02, this.playHead);
    src.start(startAt);
    this.playHead = startAt + audio.duration;
    this.sources.push(src);
    this.partnerSpeaking.set(true);
    src.onended = () => this.zone.run(() => {
      this.sources = this.sources.filter(s => s !== src);
      if (!this.sources.length && !this.spoken) this.partnerSpeaking.set(false);
    });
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
    this.partnerSpeaking.set(true);
    utterance.onend = utterance.onerror = () => this.zone.run(() => {
      this.spoken = Math.max(0, this.spoken - 1);
      if (!this.sources.length && !this.spoken) this.partnerSpeaking.set(false);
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
  }

  private finish(reason: string) {
    if (this.state() === 'ended') return;
    this.endReason.set(reason);
    this.state.set('ended');
    this.cleanup();
    this.credits.refreshSoon(); // la durée de l'appel vient d'être décomptée
    // Bilan enregistré pour le défi du jour et la progression (après l'arrivée des dernières corrections).
    setTimeout(() => this.saveStats(), 4000);
    this.onEnded();
  }

  private saveStats() {
    const r = this.report();
    if (r.seconds <= 0) return;
    const mistakes = Object.values(this.fixes()).reduce((n, f) => n + f.corrections.filter(c => c.kind !== 'suggestion').length, 0);
    this.http.post('/api/speaking/calls', {
      seconds: r.seconds, speakingSeconds: r.speakingSeconds, wordsPerMinute: r.wordsPerMinute,
      wordsPerTurn: r.wordsPerTurn, fillers: r.fillers, talkShare: r.talkShare, mistakes,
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
    this.stopMicrophone();
    this.stopPlayback();
    this.inCtx?.close().catch(() => {});
    this.outCtx?.close().catch(() => {});
    this.inCtx = this.outCtx = null;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close();
    this.ws = null;
    this.level.set(0);
  }

  private reset() {
    this.cleanup();
    this.seconds.set(0);
    this.speakingMs.set(0);
    this.turns.set([]);
    this.fixes.set({});
    this.lastFix.set(null);
    this.muted.set(false);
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
