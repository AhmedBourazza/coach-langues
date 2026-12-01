import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { CefrLevel, apiError } from './models';
import { toWav16kMono } from './wav';

/** Code de langue de l'app → langue BCP 47 pour le navigateur. */
const LOCALES: Record<string, string> = {
  en: 'en-US',
  fr: 'fr-FR',
  es: 'es-ES',
  de: 'de-DE',
  ar: 'ar-SA',
};

/** Débit de lecture selon le niveau : plus lent pour les débutants. */
const RATES: Record<CefrLevel, number> = { A1: 0.8, A2: 0.9, B1: 1, B2: 1.05, C1: 1.1 };

const AUTO_READ_KEY = 'coach.autoRead';
const LIVE_BROKEN_KEY = 'coach.liveDictationBroken';
const MAX_RECORDING_MS = 60_000;

// Types minimaux de l'API Web Speech (reconnaissance), absente des définitions TypeScript standard.
interface RecognitionResult { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEvent { resultIndex: number; results: ArrayLike<RecognitionResult> }
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

/**
 * Voix du coach :
 * - dictée « en direct » avec la reconnaissance vocale du navigateur (Chrome, Edge, Safari) ;
 * - sinon (Brave, Firefox… ou si la dictée en direct échoue), enregistrement du micro puis transcription par le serveur ;
 * - lecture à voix haute avec la synthèse vocale du navigateur.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private zone = inject(NgZone);
  private api = inject(ApiService);

  private recognitionCtor: RecognitionCtor | null =
    (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition ?? null;
  private recognition: Recognition | null = null;
  private recorder: MediaRecorder | null = null;
  private recorderTimer: ReturnType<typeof setTimeout> | null = null;

  /** Brave expose l'API de reconnaissance mais sans service derrière : elle échoue toujours. */
  private readonly isBrave = !!(globalThis.navigator as any)?.brave;
  private liveBroken = this.isBrave || readFlag(LIVE_BROKEN_KEY, sessionStorageSafe());

  private readonly canRecord =
    typeof globalThis.MediaRecorder !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;

  readonly canListen = !!this.recognitionCtor || this.canRecord;
  readonly canSpeak = typeof globalThis.speechSynthesis !== 'undefined';

  /** Micro ouvert (dictée en direct ou enregistrement). */
  readonly listening = signal(false);
  /** Enregistrement envoyé au serveur, en attente du texte. */
  readonly transcribing = signal(false);
  /** Vrai quand la dictée passe par un enregistrement (le texte n'apparaît qu'à la fin). */
  readonly recordMode = signal(this.useRecorder());
  readonly speakingText = signal<string | null>(null);
  readonly autoRead = signal(readFlag(AUTO_READ_KEY, localStorageSafe()));

  setAutoRead(on: boolean) {
    this.autoRead.set(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ }
    if (!on) this.stopSpeaking();
  }

  /**
   * Écoute le micro dans la langue donnée. <paramref name="onText"/> reçoit le texte reconnu
   * (au fil de la dictée en mode direct, en une fois en mode enregistrement).
   * La promesse se termine à la fin de l'écoute, ou échoue avec un message lisible.
   */
  listen(language: string, onText: (text: string) => void): Promise<void> {
    this.stopListening();
    this.stopSpeaking(); // ne pas enregistrer la voix du coach
    return this.useRecorder() ? this.record(onText) : this.listenLive(language, onText);
  }

  /** Arrête l'écoute ; en mode enregistrement, l'audio est alors envoyé pour transcription. */
  stopListening() {
    this.recognition?.stop();
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  /** Lit un texte à voix haute dans la langue donnée, au débit adapté au niveau. */
  speak(text: string, language: string, level: CefrLevel = 'B1') {
    if (!this.canSpeak || !text.trim()) return;
    const synth = globalThis.speechSynthesis;
    synth.cancel();

    const locale = LOCALES[language] ?? language;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.rate = RATES[level] ?? 1;
    const voice = pickVoice(synth.getVoices(), locale);
    if (voice) utterance.voice = voice;

    utterance.onend = utterance.onerror = () => this.zone.run(() => {
      if (this.speakingText() === text) this.speakingText.set(null);
    });
    this.speakingText.set(text);
    synth.speak(utterance);
  }

  stopSpeaking() {
    if (this.canSpeak) globalThis.speechSynthesis.cancel();
    this.speakingText.set(null);
  }

  private useRecorder() {
    return this.canRecord && (!this.recognitionCtor || this.liveBroken);
  }

  /** Dictée en direct avec la reconnaissance vocale du navigateur. */
  private listenLive(language: string, onText: (text: string) => void): Promise<void> {
    const rec = new this.recognitionCtor!();
    rec.lang = LOCALES[language] ?? language;
    rec.interimResults = true;
    rec.continuous = false;
    this.recognition = rec;

    return new Promise<void>((resolve, reject) => {
      let finalText = '';
      rec.onresult = e => this.zone.run(() => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        onText((finalText + interim).trim());
      });
      rec.onerror = e => this.zone.run(() => {
        this.listening.set(false);
        if (e.error === 'no-speech' || e.error === 'aborted') return resolve();
        if (e.error === 'network' && this.canRecord) {
          // Le navigateur n'a pas de service de dictée : on passe à l'enregistrement pour la suite.
          this.liveBroken = true;
          this.recordMode.set(true);
          try { sessionStorage.setItem(LIVE_BROKEN_KEY, '1'); } catch { /* stockage indisponible */ }
          return reject(new Error('Ce navigateur ne gère pas la dictée en direct. Clique à nouveau sur 🎤 : ta voix sera enregistrée puis transcrite.'));
        }
        reject(new Error(errorMessage(e.error)));
      });
      rec.onend = () => this.zone.run(() => {
        this.listening.set(false);
        this.recognition = null;
        resolve();
      });

      this.listening.set(true);
      try {
        rec.start();
      } catch {
        this.listening.set(false);
        reject(new Error('Impossible de démarrer le micro.'));
      }
    });
  }

  /** Enregistre le micro jusqu'à l'arrêt (ou 1 minute), puis envoie l'audio au serveur pour transcription. */
  private async record(onText: (text: string) => void): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = (e as DOMException)?.name;
      throw new Error(name === 'NotFoundError' ? errorMessage('audio-capture') : errorMessage('not-allowed'));
    }

    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    this.recorder = recorder;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };

    const stopped = new Promise<void>(resolve => (recorder.onstop = () => resolve()));
    recorder.start();
    this.listening.set(true);
    this.recorderTimer = setTimeout(() => this.stopListening(), MAX_RECORDING_MS);

    await stopped;
    if (this.recorderTimer) clearTimeout(this.recorderTimer);
    stream.getTracks().forEach(t => t.stop());
    this.recorder = null;
    this.zone.run(() => this.listening.set(false));

    const recording = new Blob(chunks, { type: recorder.mimeType });
    if (recording.size < 1000) return; // clic trop court, rien à transcrire

    this.zone.run(() => this.transcribing.set(true));
    try {
      const wav = await toWav16kMono(recording);
      const { text } = await this.api.transcribe(wav);
      this.zone.run(() => {
        if (text.trim()) onText(text.trim());
      });
      if (!text.trim()) throw new UserFacingError('Je n\'ai rien entendu. Rapproche-toi du micro et réessaie.');
    } catch (e) {
      if (e instanceof UserFacingError) throw e;
      if (e instanceof HttpErrorResponse) throw new Error(apiError(e, 'La transcription a échoué, réessaie.'));
      throw new Error('La transcription a échoué, réessaie.');
    } finally {
      this.zone.run(() => this.transcribing.set(false));
    }
  }
}

class UserFacingError extends Error {}

/** Préfère une voix de la bonne langue et de la bonne région, puis une voix « naturelle » si le navigateur en propose. */
function pickVoice(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | null {
  const lang = locale.split('-')[0];
  const candidates = voices.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(lang));
  if (!candidates.length) return null;
  const score = (v: SpeechSynthesisVoice) =>
    (v.lang.replace('_', '-').toLowerCase() === locale.toLowerCase() ? 2 : 0) +
    (/natural|neural|google|online/i.test(v.name) ? 1 : 0);
  return [...candidates].sort((a, b) => score(b) - score(a))[0];
}

function errorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Accès au micro refusé. Autorise le micro pour ce site dans ton navigateur.';
    case 'audio-capture':
      return 'Aucun micro détecté.';
    case 'network':
      return 'La dictée vocale nécessite une connexion internet.';
    default:
      return 'La dictée vocale a rencontré un problème, réessaie.';
  }
}

function localStorageSafe(): Storage | null {
  try { return localStorage; } catch { return null; }
}

function sessionStorageSafe(): Storage | null {
  try { return sessionStorage; } catch { return null; }
}

function readFlag(key: string, storage: Storage | null): boolean {
  try { return storage?.getItem(key) === '1'; } catch { return false; }
}
