import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';

/** Identité de l'éditeur et de l'hébergeur, renseignée dans la configuration du serveur. */
export interface LegalInfo {
  publisherName: string | null;
  publisherStatus: string | null;
  publisherAddress: string | null;
  siret: string | null;
  contactEmail: string | null;
  publicationDirector: string | null;
  hostName: string | null;
  hostAddress: string | null;
  hostPhone: string | null;
  hostCountry: string | null;
  termsVersion: string;
  inactiveAccountDays: number;
  aiProviderMayTrain?: boolean;
  demoEnabled?: boolean;
  googleClientId?: string | null;
}


@Injectable({ providedIn: 'root' })
export class LegalService {
  private http = inject(HttpClient);
  readonly info = signal<LegalInfo | null>(null);
  private loading = false;

  load() {
    if (this.info() || this.loading) return;
    this.loading = true;
    this.http.get<LegalInfo>('/api/legal').subscribe({
      next: i => this.info.set(i),
      error: () => (this.loading = false),
    });
  }
}
