import { Injectable, NgZone, inject, signal } from '@angular/core';
import { CefrLevel } from './models';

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
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

/**
 * Voix du coach, avec les API du navigateur (aucun service supplémentaire) :
 * - reconnaissance vocale (micro → texte), disponible sur Chrome, Edge et Safari ;
 * - synthèse vocale (texte → voix), disponible partout.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private zone = inject(NgZone);
  private recognitionCtor: RecognitionCtor | null =
    (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition ?? null;
  private recognition: Recognition | null = null;

  readonly canListen = !!this.recognitionCtor;
  readonly canSpeak = typeof globalThis.speechSynthesis !== 'undefined';

  readonly listening = signal(false);
  readonly speakingText = signal<string | null>(null);
  readonly autoRead = signal(readAutoRead());

  setAutoRead(on: boolean) {
    this.autoRead.set(on);
    try { localStorage.setItem(AUTO_READ_KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ }
    if (!on) this.stopSpeaking();
  }

  /**
   * Écoute le micro dans la langue donnée.
   * <paramref name="onText"/> reçoit le texte reconnu au fil de la dictée (partiel puis final).
   * Renvoie une promesse résolue à la fin de l'écoute, rejetée avec un message en cas d'erreur.
   */
  listen(language: string, onText: (text: string, final: boolean) => void): Promise<void> {
    if (!this.recognitionCtor) return Promise.reject(new Error('La dictée vocale n\'est pas disponible dans ce navigateur. Essaie Chrome ou Edge.'));
    this.stopListening();
    this.stopSpeaking(); // ne pas enregistrer la voix du coach

    const rec = new this.recognitionCtor();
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
        onText((finalText + interim).trim(), interim.length === 0);
      });
      rec.onerror = e => this.zone.run(() => {
        this.listening.set(false);
        if (e.error === 'no-speech' || e.error === 'aborted') resolve();
        else reject(new Error(errorMessage(e.error)));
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

  stopListening() {
    this.recognition?.stop();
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
}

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

function readAutoRead(): boolean {
  try { return localStorage.getItem(AUTO_READ_KEY) === '1'; } catch { return false; }
}
