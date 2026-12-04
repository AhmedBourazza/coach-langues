import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { I18n } from './i18n';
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
const MAX_RECORDING_MS = 60_000;

/**
 * Voix du coach :
 * - dictée : enregistrement du micro puis transcription par le serveur, identique dans tous les navigateurs
 *   (la reconnaissance intégrée aux navigateurs n'est pas fiable : absente de Firefox, en panne dans Brave…) ;
 * - lecture à voix haute avec la synthèse vocale du navigateur.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private zone = inject(NgZone);
  private api = inject(ApiService);
  private i18n = inject(I18n);

  private recorder: MediaRecorder | null = null;
  private recorderTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly canRecord =
    typeof globalThis.MediaRecorder !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;

  readonly canListen = this.canRecord;
  readonly canSpeak = typeof globalThis.speechSynthesis !== 'undefined';

  /** Micro ouvert (enregistrement en cours). */
  readonly listening = signal(false);
  /** Enregistrement envoyé au serveur, en attente du texte. */
  readonly transcribing = signal(false);
  /** La dictée passe toujours par un enregistrement : le texte apparaît à la fin. */
  readonly recordMode = signal(true);
  readonly speakingText = signal<string | null>(null);
  readonly autoRead = signal(readFlag(AUTO_READ_KEY, localStorageSafe()));

  setAutoRead(on: boolean) {
    this.autoRead.set(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ }
    if (!on) this.stopSpeaking();
  }

  /**
   * Enregistre le micro ; <paramref name="onText"/> reçoit le texte transcrit par le serveur (dans la langue apprise).
   * La promesse se termine après la transcription, ou échoue avec un message lisible.
   */
  listen(_language: string, onText: (text: string) => void): Promise<void> {
    this.stopListening();
    this.stopSpeaking(); // ne pas enregistrer la voix du coach
    return this.record(onText);
  }

  /** Arrête l'écoute ; en mode enregistrement, l'audio est alors envoyé pour transcription. */
  stopListening() {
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

  /** Enregistre le micro jusqu'à l'arrêt (ou 1 minute), puis envoie l'audio au serveur pour transcription. */
  private async record(onText: (text: string) => void): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = (e as DOMException)?.name;
      throw new Error(name === 'NotFoundError' ? errorMessage('audio-capture', this.i18n) : errorMessage('not-allowed', this.i18n));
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
      if (!text.trim()) throw new UserFacingError(this.i18n.t('speech.nothingHeard'));
    } catch (e) {
      if (e instanceof UserFacingError) throw e;
      if (e instanceof HttpErrorResponse) throw new Error(apiError(e, this.i18n.t('speech.transcribeFailed')));
      throw new Error(this.i18n.t('speech.transcribeFailed'));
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
