import { HttpClient } from '@angular/common/http';
import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { pickVoice } from '../core/speech.service';
import { ItemView, SegmentText, voiceInfo } from './toeic';

/** Un passage prêt à jouer : l'audio du serveur, ou le texte pour la voix du navigateur. */
export type Clip = { url: string } | { text: string; locale: string; female: boolean };

export type AudioState = 'idle' | 'loading' | 'playing' | 'error';

/** Silence entre deux passages : plus long avant les réponses de la Part 2, comme à l'examen. */
const GAP_MS = 700;
const MAX_CLIPS = 80;
/** Délai pour que la voix du navigateur commence à parler ; au-delà, la lecture est en échec (et non bloquée). */
const START_MS = 6000;
const NO_VOICE = 'no-voice';
/** Identifiant réservé aux annonces d'examen dans l'adresse de l'audio (même que l'API). */
const DIRECTIONS_ID = 'directions';

/**
 * Lecture des questions d'écoute. Chaque passage est demandé au serveur (audio synthétisé une fois pour tout le site) ;
 * sans voix du serveur (204) ou en cas d'échec, le navigateur le lit avec une voix de la bonne région (US, GB, AU).
 * Les passages de l'ensemble suivant peuvent être préchargés pendant qu'on répond.
 */
@Injectable({ providedIn: 'root' })
export class ToeicAudio implements OnDestroy {
  private http = inject(HttpClient);
  private clips = new Map<string, Promise<Clip>>();
  private element: HTMLAudioElement | null = null;
  private run = 0;

  readonly state = signal<AudioState>('idle');
  /** Ensemble et passage en cours de lecture. */
  readonly current = signal<{ itemId: string; segment: number } | null>(null);
  /** Vrai dès qu'un passage a été lu par la voix du navigateur. */
  readonly browserVoice = signal(false);
  /** Dernier échec de lecture : l'ensemble concerné, et s'il manque une voix anglaise au navigateur. */
  readonly failure = signal<{ itemId: string; reason: 'voice' | 'audio' } | null>(null);

  /** Charge les passages d'un ensemble sans les jouer. */
  prefetch(item: ItemView) {
    item.segments.forEach((_, i) => this.load(item.id, i).catch(() => {}));
  }

  /**
   * Joue les passages d'un ensemble, l'un après l'autre. Rend vrai à la fin, faux si la lecture a été arrêtée.
   * Une erreur (aucun moyen de lire) met l'état « error ».
   */
  async play(item: ItemView, from = 0): Promise<boolean> {
    const run = ++this.run;
    this.halt();
    this.state.set('loading');
    this.failure.set(null);
    try {
      for (let i = from; i < item.segments.length; i++) {
        const clip = await this.load(item.id, i);
        if (run !== this.run) return false;
        if (i > from) await wait(item.part === 2 && i === 1 ? GAP_MS * 2 : GAP_MS);
        if (run !== this.run) return false;
        this.current.set({ itemId: item.id, segment: i });
        this.state.set('playing');
        await this.playClip(clip, item.id, i);
        if (run !== this.run) return false;
      }
      this.state.set('idle');
      this.current.set(null);
      return true;
    } catch (e) {
      if (run !== this.run) return false;
      this.state.set('error');
      this.current.set(null);
      this.failure.set({ itemId: item.id, reason: e instanceof Error && e.message === NO_VOICE ? 'voice' : 'audio' });
      return false;
    }
  }

  /**
   * Joue une annonce d'examen (début du Listening, d'une partie…), lue par la voix fixe du surveillant.
   * Rend vrai à la fin, faux si elle a été arrêtée ou n'a pas pu être lue (état « error »).
   */
  async playDirections(number: number): Promise<boolean> {
    const run = ++this.run;
    this.halt();
    this.state.set('loading');
    this.failure.set(null);
    try {
      const clip = await this.load(DIRECTIONS_ID, number);
      if (run !== this.run) return false;
      this.current.set({ itemId: DIRECTIONS_ID, segment: number });
      this.state.set('playing');
      await this.playClip(clip, DIRECTIONS_ID, number);
      if (run !== this.run) return false;
      this.state.set('idle');
      this.current.set(null);
      return true;
    } catch (e) {
      if (run !== this.run) return false;
      this.state.set('error');
      this.current.set(null);
      this.failure.set({ itemId: DIRECTIONS_ID, reason: e instanceof Error && e.message === NO_VOICE ? 'voice' : 'audio' });
      return false;
    }
  }

  /** Charge une annonce sans la jouer. */
  prefetchDirections(number: number) {
    this.load(DIRECTIONS_ID, number).catch(() => {});
  }

  stop() {
    this.run++;
    this.halt();
    this.state.set('idle');
    this.current.set(null);
  }

  ngOnDestroy() {
    this.stop();
    for (const p of this.clips.values()) p.then(c => 'url' in c && URL.revokeObjectURL(c.url)).catch(() => {});
    this.clips.clear();
  }

  private load(itemId: string, segment: number): Promise<Clip> {
    const key = `${itemId}/${segment}`;
    let clip = this.clips.get(key);
    if (!clip) {
      clip = this.fetchClip(itemId, segment);
      clip.catch(() => this.clips.delete(key)); // un échec se retente au prochain essai
      this.clips.set(key, clip);
      this.trim();
    }
    return clip;
  }

  private async fetchClip(itemId: string, segment: number): Promise<Clip> {
    const url = `/api/exams/toeic/audio/${encodeURIComponent(itemId)}/${segment}`;
    try {
      const res = await firstValueFrom(this.http.get(url, { observe: 'response', responseType: 'blob' }));
      if (res.status === 200 && res.body && res.body.size > 0) return { url: URL.createObjectURL(res.body) };
    } catch { /* voix du serveur indisponible : le navigateur lit le texte */ }
    const text = await firstValueFrom(this.http.get<SegmentText>(`${url}/text`));
    return { text: text.text, locale: text.locale, female: text.female };
  }

  private trim() {
    while (this.clips.size > MAX_CLIPS) {
      const [oldest, clip] = this.clips.entries().next().value as [string, Promise<Clip>];
      this.clips.delete(oldest);
      clip.then(c => 'url' in c && URL.revokeObjectURL(c.url)).catch(() => {});
    }
  }

  private playClip(clip: Clip, itemId: string, segment: number): Promise<void> {
    if ('url' in clip) return this.playUrl(clip.url);
    return speak(clip.text, clip.locale, clip.female, () => this.browserVoice.set(true));
  }

  private playUrl(url: string): Promise<void> {
    const audio = (this.element ??= new Audio());
    return new Promise<void>((resolve, reject) => {
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error('audio'));
      audio.src = url;
      audio.play().catch(reject);
    });
  }

  private halt() {
    if (this.element) {
      this.element.onended = null;
      this.element.onerror = null;
      this.element.pause();
    }
    globalThis.speechSynthesis?.cancel();
  }
}

function wait(ms: number) {
  return new Promise<void>(r => setTimeout(r, ms));
}

/** L'énoncé en cours : sans référence, Chrome peut le libérer et ne jamais signaler la fin. */
let speaking: SpeechSynthesisUtterance | null = null;

/**
 * Voix du navigateur : la bonne région d'abord (en-GB, en-AU…), une voix naturelle si possible.
 * Échoue tout de suite sans voix anglaise, et après quelques secondes si la voix ne démarre pas ;
 * une fin jamais signalée est remplacée par une durée maximale, pour que la séance ne reste jamais bloquée.
 */
function speak(text: string, locale: string, female: boolean, onStart: () => void): Promise<void> {
  const synth = globalThis.speechSynthesis;
  if (!synth) return Promise.reject(new Error(NO_VOICE));
  return voices(synth).then(list => new Promise<void>((resolve, reject) => {
    const lang = locale.split('-')[0].toLowerCase();
    if (!list.some(v => v.lang.replace('_', '-').toLowerCase().startsWith(lang))) { reject(new Error(NO_VOICE)); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    const regional = list.filter(v => v.lang.replace('_', '-').toLowerCase() === locale.toLowerCase());
    const feminine = /female|woman|zira|susan|hazel|libby|sonia|natasha|karen|samantha|aria|jenny/i;
    const masculine = /\bmale\b|\bman\b|david|george|ryan|william|guy|daniel|mark/i;
    const byGender = regional.find(v => (female ? feminine.test(v.name) : masculine.test(v.name) && !feminine.test(v.name)));
    utterance.voice = byGender ?? pickVoice(list, locale);
    utterance.rate = 0.95;
    let started = false;
    const finish = (error?: Error) => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
      if (speaking === utterance) speaking = null;
      if (error) reject(error); else resolve();
    };
    const startTimer = setTimeout(() => {
      if (started || synth.speaking) return;
      finish(new Error('speech'));
      synth.cancel();
    }, START_MS);
    const endTimer = setTimeout(() => finish(), START_MS + text.split(/\s+/).length * 900);
    utterance.onstart = () => { started = true; onStart(); };
    utterance.onend = () => finish();
    utterance.onerror = e => finish(e.error === 'interrupted' || e.error === 'canceled' ? undefined : new Error(e.error));
    speaking = utterance;
    synth.speak(utterance);
  }));
}

function voices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise(resolve => {
    const done = () => resolve(synth.getVoices());
    synth.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 800);
  });
}

/** Libellé d'accent d'une voix (pour « Accent : britannique »). */
export const accentOf = (voice: string) => voiceInfo(voice).accent;
