import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Scenario, Session, TurnResponse } from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);

  scenarios() {
    return firstValueFrom(this.http.get<Scenario[]>('/api/scenarios'));
  }

  startSession(scenarioId: number) {
    return firstValueFrom(this.http.post<Session>('/api/sessions', { scenarioId }));
  }

  session(id: string) {
    return firstValueFrom(this.http.get<Session>(`/api/sessions/${id}`));
  }

  send(sessionId: string, text: string) {
    return firstValueFrom(this.http.post<TurnResponse>(`/api/sessions/${sessionId}/messages`, { text }));
  }

  endSession(sessionId: string) {
    return firstValueFrom(this.http.post<void>(`/api/sessions/${sessionId}/end`, {}));
  }
}
