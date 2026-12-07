import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { I18n } from './i18n';
import { ApiService } from './api.service';
import { CefrLevel, apiError } from './models';
import { toWav16kMono } from './wav';

/** Code de langue de l'app → langue BCP 47 pour le navigateur. */
export const LOCALES: Record<string, string> = {
  en: 'en-US',
  fr: 'fr-FR',
  es: 'es-ES',
  de: 'de-DE',
  ar: 'ar-SA',
};

/** Débit de lecture selon le niveau : plus lent pour les débutants. */
/** Débit « lent » demandé par l'apprenant (écoute d'un message difficile). */
const SLOW = 0.78;
const RATES: Record<CefrLevel, number> = { A1: 0.8, A2: 0.9, B1: 1, B2: 1.05, C1: 1.1 };

const AUTO_READ_KEY = 'coach.autoRead';
const MAX_RECORDING_MS = 60_000;
/** Silence après la parole qui termine la dictée. */
const SILENCE_STOP_MS = 1600;
/** Sans voix détectée, la dictée s'arrête au bout de ce délai. */
const NO_SPEECH_STOP_MS = 8000;

/**
 * Voix du coach :
 * - dictée : enregistrement du micro puis transcription par le serveur, identique dans tous les navigateurs
 *   (la reconnaissance intégrée aux navigateurs n'est pas fiable : absente de Firefox, en panne dans Brave…) ;
 * - lecture à voix haute avec une voix naturelle générée par le serveur ; la voix du navigateur prend le relais si besoin.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private zone = inject(NgZone);
  private api = inject(ApiService);
  private i18n = inject(I18n);
  private http = inject(HttpClient);
  /** Audio déjà reçu, par phrase : rejouer ne coûte rien. */
  private audioCache = new Map<string, string>();
  /** Voix en cours de téléchargement, par phrase : une seule requête même si on relance la lecture entre-temps. */
  private pendingAudio = new Map<string, Promise<Blob>>();
  private audio: HTMLAudioElement | null = null;
  /** La voix du serveur a échoué plusieurs fois de suite (panne, quota) : on n'insiste pas pendant un moment. */
  private serverVoiceOffUntil = 0;
  /** Échecs de suite de la voix du serveur ; remis à zéro dès qu'une phrase passe. */
  private serverVoiceFailures = 0;

  private recorder: MediaRecorder | null = null;
  private cancelled = false;
  private heardSpeech = false;
  /** Durée de la parole de la dernière dictée, du premier au dernier son de voix (compte pour le défi du jour). */
  private spokenMs = 0;
  private recorderTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly canRecord =
    typeof globalThis.MediaRecorder !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;

  readonly canListen = this.canRecord;
  readonly canSpeak = typeof globalThis.speechSynthesis !== 'undefined' || typeof globalThis.Audio !== 'undefined';

  /** Micro ouvert (enregistrement en cours). */
  readonly listening = signal(false);
  /** Volume du micro (0 à 1), pour l'onde affichée pendant la dictée. */
  readonly level = signal(0);
  /** Secondes écoulées depuis le début de la dictée. */
  readonly elapsed = signal(0);
  readonly maxSeconds = MAX_RECORDING_MS / 1000;
  /** Enregistrement envoyé au serveur, en attente du texte. */
  readonly transcribing = signal(false);
  /** La dictée passe toujours par un enregistrement : le texte apparaît à la fin. */
  readonly recordMode = signal(true);
  readonly speakingText = signal<string | null>(null);
  /** Phrase dont l'audio est en préparation (afficher un loader sur son bouton). */
  readonly preparingText = signal<string | null>(null);
  readonly autoRead = signal(readFlag(AUTO_READ_KEY, localStorageSafe()));

  setAutoRead(on: boolean) {
    this.autoRead.set(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ }
    if (!on) this.stopSpeaking();
  }

  /**
   * Enregistre le micro ; <paramref name="onText"/> reçoit le texte transcrit par le serveur, tel que dit (jamais
   * traduit), et otherLanguage si l'apprenant a parlé dans une autre langue que celle qu'il apprend.
   * purpose « repeat » : l'apprenant redit une phrase donnée (« Redis-le », « Répète après moi ») ; c'est gratuit.
   * La promesse se termine après la transcription, ou échoue avec un message lisible.
   */
  listen(_language: string, onText: (text: string, otherLanguage: boolean) => void, context?: string, purpose?: 'repeat'): Promise<void> {
    this.stopListening();
    this.stopSpeaking(); // ne pas enregistrer la voix du coach
    return this.record(onText, context, purpose);
  }

  /** Annule la dictée en cours : rien n'est envoyé, aucun crédit dépensé. */
  cancelListening() {
    if (this.recorder?.state !== 'recording') return;
    this.cancelled = true;
    this.recorder.stop();
  }

  /** Arrête l'écoute ; en mode enregistrement, l'audio est alors envoyé pour transcription. */
  stopListening() {
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  /** Lit un texte à voix haute dans la langue donnée, au débit adapté au niveau (« slow » : encore plus lentement). */
  speak(text: string, language: string, level: CefrLevel = 'B1', slow = false) {
    if (!this.canSpeak || !text.trim()) return;
    this.stopSpeaking();
    this.speakingText.set(text);
    this.speakNatural(text, level, slow).then(ok => {
      if (!ok && this.speakingText() === text) this.speakBrowser(text, language, level, slow);
    });
  }

  /** Voix naturelle du serveur ; false si indisponible (la voix du navigateur prend alors le relais). */
  private async speakNatural(text: string, level: CefrLevel, slow = false): Promise<boolean> {
    if (typeof globalThis.Audio === 'undefined' || Date.now() < this.serverVoiceOffUntil) return false;
    let url = this.audioCache.get(text);
    if (!url) {
      this.preparingText.set(text);
      try {
        // Même phrase déjà demandée et pas encore reçue (relancée pendant le chargement) : on attend cette réponse.
        let request = this.pendingAudio.get(text);
        if (!request) {
          request = firstValueFrom(this.http.post('/api/speech/speak', { text }, { responseType: 'blob' }));
          this.pendingAudio.set(text, request);
          request.then(() => this.pendingAudio.delete(text), () => this.pendingAudio.delete(text));
        }
        const blob = await request;
        this.serverVoiceFailures = 0;
        url = this.audioCache.get(text); // déjà rangée par la première demande
        if (!url) {
          url = URL.createObjectURL(blob);
          if (this.audioCache.size > 150) {
            const [first, oldUrl] = this.audioCache.entries().next().value!;
            URL.revokeObjectURL(oldUrl); this.audioCache.delete(first);
          }
          this.audioCache.set(text, url);
        }
      } catch (e) {
        // Un échec isolé (serveur qui redémarre, phrase refusée) ne fait lire QUE cette phrase par la voix du navigateur :
        // la suivante redemande la voix naturelle. Auparavant, un seul échec la coupait 5 minutes. Plus de crédits (402)
        // ou trop de demandes (429) : cette phrase seulement. Des échecs de suite (panne, quota du fournisseur) font
        // patienter avant de réessayer : 30 s, puis 1 min, 2 min… jusqu'à 5 min.
        if (e instanceof HttpErrorResponse && (e.status === 0 || e.status >= 500) && ++this.serverVoiceFailures >= 2)
          this.serverVoiceOffUntil = Date.now() + Math.min(5 * 60_000, 30_000 * 2 ** (this.serverVoiceFailures - 2));
        return false;
      } finally {
        if (this.preparingText() === text) this.preparingText.set(null);
      }
    }
    if (this.speakingText() !== text) return true; // arrêté entre-temps
    const audio = new Audio(url);
    audio.playbackRate = Math.min(1, RATES[level] ?? 1) * (slow ? SLOW : 1); // plus lent pour les débutants, jamais accéléré
    audio.onended = audio.onerror = () => this.zone.run(() => {
      if (this.speakingText() === text) this.speakingText.set(null);
    });
    this.audio = audio;
    try { await audio.play(); return true; } catch { this.audio = null; return false; }
  }

  private speakBrowser(text: string, language: string, level: CefrLevel, slow = false) {
    const synth = globalThis.speechSynthesis;
    if (!synth) { this.speakingText.set(null); return; }
    const locale = LOCALES[language] ?? language;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.rate = (RATES[level] ?? 1) * (slow ? SLOW : 1);
    const voice = pickVoice(synth.getVoices(), locale);
    if (voice) utterance.voice = voice;
    utterance.onend = utterance.onerror = () => this.zone.run(() => {
      if (this.speakingText() === text) this.speakingText.set(null);
    });
    synth.speak(utterance);
  }

  stopSpeaking() {
    this.preparingText.set(null);
    this.audio?.pause();
    this.audio = null;
    globalThis.speechSynthesis?.cancel();
    this.speakingText.set(null);
  }

  /**
   * Enregistre le micro et s'arrête tout seul après un court silence (ou au clic, ou au bout d'1 minute),
   * puis envoie l'audio compressé au serveur pour transcription.
   */
  private async record(onText: (text: string, otherLanguage: boolean) => void, context?: string, purpose?: 'repeat'): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (e) {
      const name = (e as DOMException)?.name;
      throw new Error(name === 'NotFoundError' ? errorMessage('audio-capture', this.i18n) : errorMessage('not-allowed', this.i18n));
    }

    const recorder = new MediaRecorder(stream, pickRecorderOptions());
    const chunks: Blob[] = [];
    this.recorder = recorder;
    this.cancelled = false;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };

    const stopped = new Promise<void>(resolve => (recorder.onstop = () => resolve()));
    recorder.start();
    const stopMeter = this.watchLevel(stream);
    this.zone.run(() => { this.listening.set(true); this.elapsed.set(0); });
    this.recorderTimer = setTimeout(() => this.stopListening(), MAX_RECORDING_MS);

    await stopped;
    stopMeter();
    if (this.recorderTimer) clearTimeout(this.recorderTimer);
    stream.getTracks().forEach(t => t.stop());
    this.recorder = null;
    this.zone.run(() => { this.listening.set(false); this.level.set(0); });

    const recording = new Blob(chunks, { type: recorder.mimeType });
    if (this.cancelled || recording.size < 1000) return; // annulé, ou clic trop court
    if (!this.heardSpeech) throw new UserFacingError(this.i18n.t('speech.nothingHeard'));

    this.zone.run(() => this.transcribing.set(true));
    try {
      let heard: { text: string; otherLanguage?: boolean };
      try {
        // Format compressé du navigateur (Opus, AAC) : jusqu'à 20 fois plus léger que le WAV.
        heard = await this.api.transcribe(recording, fileName(recording.type), context, { purpose, spokenMs: this.spokenMs });
      } catch (e) {
        // Le moteur de secours n'accepte pas ce format : on renvoie en WAV.
        if (!(e instanceof HttpErrorResponse && e.status === 415)) throw e;
        heard = await this.api.transcribe(await toWav16kMono(recording), 'dictee.wav', context, { purpose, spokenMs: this.spokenMs });
      }
      const text = heard.text;
      this.zone.run(() => {
        if (text.trim()) onText(text.trim(), !!heard.otherLanguage);
      });
      if (!text.trim()) throw new UserFacingError(this.i18n.t('speech.nothingHeard'));
    } catch (e) {
      if (e instanceof UserFacingError) throw e;
      if (e instanceof HttpErrorResponse) throw new Error(apiError(e, this.i18n.t('speech.transcribeFailed')));
      throw new Error(this.i18n.t('speech.transcribeFailed'));
    } finally {
      this.zone.run(() => this.transcribing.set(false));
    }
  }

  /**
   * Mesure le volume du micro (pour l'onde affichée) et détecte la fin de la parole :
   * après avoir entendu la voix, 1,6 s de silence arrête l'enregistrement. Sans voix pendant 8 s, on arrête aussi.
   */
  private watchLevel(stream: MediaStream): () => void {
    this.heardSpeech = false;
    this.spokenMs = 0;
    let ctx: AudioContext;
    try { ctx = new AudioContext(); } catch { return () => {}; }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let lastVoice = started;
    let firstVoice = 0;
    let noise = 0.01; // bruit de fond estimé au début
    let frame = 0;

    const tick = () => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      const now = performance.now();
      if (now - started < 300) noise = Math.max(noise, rms); // calibrage sur les premières millisecondes
      const voice = rms > Math.max(0.02, noise * 2.5);
      if (voice) {
        if (!this.heardSpeech) firstVoice = now;
        this.heardSpeech = true;
        lastVoice = now;
        this.spokenMs = lastVoice - firstVoice;
      }

      this.zone.run(() => {
        this.level.set(Math.min(1, rms * 8));
        this.elapsed.set(Math.floor((now - started) / 1000));
      });
      if (this.heardSpeech && now - lastVoice > SILENCE_STOP_MS) return this.stopListening();
      if (!this.heardSpeech && now - started > NO_SPEECH_STOP_MS) return this.stopListening();
      frame = requestAnimationFrame(tick);
    };
    this.zone.runOutsideAngular(() => (frame = requestAnimationFrame(tick)));
    return () => { cancelAnimationFrame(frame); ctx.close().catch(() => {}); };
  }
}

/** Opus (WebM/Ogg) si possible, sinon AAC (Safari) ; à défaut, le format par défaut du navigateur. */
function pickRecorderOptions(): MediaRecorderOptions | undefined {
  const types = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const mimeType = types.find(t => MediaRecorder.isTypeSupported?.(t));
  return mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined;
}

function fileName(type: string) {
  return type.includes('ogg') ? 'dictee.ogg' : type.includes('mp4') ? 'dictee.m4a' : 'dictee.webm';
}

class UserFacingError extends Error {}

/** Préfère une voix de la bonne langue et de la bonne région, puis une voix « naturelle » si le navigateur en propose. */
export function pickVoice(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | null {
  const lang = locale.split('-')[0];
  const candidates = voices.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(lang));
  if (!candidates.length) return null;
  const score = (v: SpeechSynthesisVoice) =>
    (v.lang.replace('_', '-').toLowerCase() === locale.toLowerCase() ? 2 : 0) +
    (/natural|neural|google|online/i.test(v.name) ? 1 : 0);
  return [...candidates].sort((a, b) => score(b) - score(a))[0];
}

function errorMessage(code: string, i18n: I18n): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return i18n.t('speech.micDenied');
    case 'audio-capture':
      return i18n.t('speech.noMic');
    default:
      return i18n.t('speech.failed');
  }
}

function localStorageSafe(): Storage | null {
  try { return localStorage; } catch { return null; }
}

function readFlag(key: string, storage: Storage | null): boolean {
  try { return storage?.getItem(key) === '1'; } catch { return false; }
}
