import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Scenario, Session, SessionSummary, TurnResponse, VocabularyItem, VocabularyList } from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);

  scenarios() {
    return firstValueFrom(this.http.get<Scenario[]>('/api/scenarios'));
  }

  startSession(scenarioId: number) {
    return firstValueFrom(this.http.post<Session>('/api/sessions', { scenarioId }));
  }

  /** Conversation en cours, ou null s'il n'y en a pas. */
  currentSession() {
    return firstValueFrom(this.http.get<Session | null>('/api/sessions/current'));
  }

  session(id: string) {
    return firstValueFrom(this.http.get<Session>(`/api/sessions/${id}`));
  }

  send(sessionId: string, text: string, spoken = false) {
    return firstValueFrom(this.http.post<TurnResponse>(`/api/sessions/${sessionId}/messages`, { text, spoken }));
  }

  /** Termine la conversation et renvoie son bilan. */
  endSession(sessionId: string) {
    return firstValueFrom(this.http.post<SessionSummary>(`/api/sessions/${sessionId}/end`, {}));
  }

  summary(sessionId: string) {
    return firstValueFrom(this.http.get<SessionSummary>(`/api/sessions/${sessionId}/summary`));
  }

  /**
   * Transcription d'une dictée, mot pour mot et dans la langue parlée (jamais traduite) ; le contexte (dernière réplique
   * du partenaire) aide à reconnaître les mots attendus. otherLanguage : l'apprenant a parlé dans une autre langue.
   */
  transcribe(audio: Blob, fileName = 'dictee.wav', context?: string) {
    const form = new FormData();
    form.append('audio', audio, fileName);
    if (context) form.append('context', context.slice(0, 300));
    return firstValueFrom(this.http.post<{ text: string; otherLanguage?: boolean }>('/api/speech/transcribe', form));
  }

  vocabulary() {
    return firstValueFrom(this.http.get<VocabularyList>('/api/vocabulary'));
  }

  dueVocabulary(limit = 20) {
    return firstValueFrom(this.http.get<VocabularyItem[]>(`/api/vocabulary/review?limit=${limit}`));
  }

  reviewWord(id: string, known: boolean) {
    return firstValueFrom(this.http.post<VocabularyItem>(`/api/vocabulary/${id}/review`, { known }));
  }

  deleteWord(id: string) {
    return firstValueFrom(this.http.delete<void>(`/api/vocabulary/${id}`));
  }
}
