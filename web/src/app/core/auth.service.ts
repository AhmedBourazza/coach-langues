import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthResponse, CefrLevel, Profile } from './models';

const TOKEN_KEY = 'coach.token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  readonly token = signal<string | null>(readToken());
  readonly profile = signal<Profile | null>(null);
  readonly isLoggedIn = computed(() => !!this.token());

  async register(email: string, password: string, displayName: string, acceptTerms: boolean) {
    this.setSession(await firstValueFrom(
      this.http.post<AuthResponse>('/api/auth/register', { email, password, displayName, acceptTerms })));
  }

  /** Compte de démonstration temporaire, sans inscription. */
  async demo() {
    this.setSession(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/demo', {})));
  }

  /** « Continuer avec Google » : le jeton Google est vérifié par l'API. */
  async google(credential: string) {
    this.setSession(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/google', { credential })));
  }

  async login(email: string, password: string) {
    this.setSession(await firstValueFrom(
      this.http.post<AuthResponse>('/api/auth/login', { email, password })));
  }

  /** Mot de passe oublié : la réponse est la même que le compte existe ou non. */
  async forgotPassword(email: string) {
    await firstValueFrom(this.http.post('/api/auth/forgot-password', { email }));
  }

  /** Nouveau mot de passe avec le lien reçu par email : ouvre une session (les autres sont révoquées). */
  async resetPassword(token: string, password: string) {
    this.setSession(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/reset-password', { token, password })));
  }

  /** Change le mot de passe : cette session reçoit un nouveau jeton, les autres appareils sont déconnectés. */
  async changePassword(currentPassword: string, newPassword: string) {
    this.setSession(await firstValueFrom(
      this.http.post<AuthResponse>('/api/profile/password', { currentPassword, newPassword })));
  }

  /** Déconnecte tous les appareils, celui-ci compris. */
  async logoutEverywhere() {
    await firstValueFrom(this.http.post('/api/profile/logout-everywhere', {}));
    this.logout();
  }

  /** Charge le profil si on a un token mais pas encore de profil (ex. après un rechargement). */
  async ensureProfile(): Promise<Profile | null> {
    if (!this.token()) return null;
    if (this.profile()) return this.profile();
    try {
      const p = await firstValueFrom(this.http.get<Profile>('/api/profile'));
      this.profile.set(p);
      return p;
    } catch {
      this.logout();
      return null;
    }
  }

  async updateProfile(body: {
    displayName: string; nativeLanguage: string; targetLanguage: string; level: CefrLevel; goal: string | null;
  }) {
    this.profile.set(await firstValueFrom(this.http.put<Profile>('/api/profile', body)));
  }

  logout() {
    this.token.set(null);
    this.profile.set(null);
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* stockage indisponible */ }
    this.router.navigateByUrl('/login');
  }

  private setSession(res: AuthResponse) {
    this.token.set(res.token);
    this.profile.set(res.profile);
    try { localStorage.setItem(TOKEN_KEY, res.token); } catch { /* stockage indisponible */ }
  }
}

function readToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
