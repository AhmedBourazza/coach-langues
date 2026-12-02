import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { apiError } from '../core/models';

/** Mon compte : exercer ses droits (accès, portabilité, effacement). */
@Component({
  selector: 'app-account',
  imports: [FormsModule, RouterLink],
  template: `
    <article class="legal-page account">
      <span class="eyebrow">Mon compte</span>
      <h1>Mes données</h1>

      <section class="card">
        <h2>Modifier mon profil</h2>
        <p class="muted">Prénom, langues, niveau, objectif.</p>
        <a class="secondary" routerLink="/onboarding">Modifier</a>
      </section>

      <section class="card">
        <h2>Télécharger mes données</h2>
        <p class="muted">Un fichier avec ton compte, toutes tes scènes, corrections et ton carnet.</p>
        <button type="button" class="secondary" (click)="download()" [disabled]="downloading()">
          {{ downloading() ? 'Préparation…' : 'Télécharger mes données' }}
        </button>
        @if (downloadError()) { <p class="error">{{ downloadError() }}</p> }
      </section>

      <section class="card danger-zone">
        <h2>Supprimer mon compte</h2>
        <p>Ton compte, tes scènes, tes corrections et ton carnet seront <strong>effacés définitivement</strong>.
          Ce n’est pas réversible.</p>
        <form (ngSubmit)="remove()" #f="ngForm">
          <label>Mot de passe, pour confirmer
            <input name="password" type="password" [(ngModel)]="password" required autocomplete="current-password" />
          </label>
          <label class="check">
            <input type="checkbox" name="sure" [(ngModel)]="sure" required />
            <span>Je comprends que tout sera supprimé.</span>
          </label>
          @if (deleteError()) { <p class="error">{{ deleteError() }}</p> }
          <button type="submit" class="hangup" [disabled]="deleting() || f.invalid || !sure">
            {{ deleting() ? 'Suppression…' : 'Supprimer définitivement' }}
          </button>
        </form>
      </section>

      <p class="muted small">Plus d’informations dans la <a routerLink="/confidentialite">politique de confidentialité</a>.</p>
    </article>
  `,
})
export class AccountPage {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  downloading = signal(false);
  downloadError = signal<string | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);
  password = '';
  sure = false;

  async download() {
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      const blob = await firstValueFrom(this.http.get('/api/profile/export', { responseType: 'blob' }));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mes-donnees-replique.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      this.downloadError.set(apiError(e, 'Téléchargement impossible, réessaie.'));
    } finally {
      this.downloading.set(false);
    }
  }

  async remove() {
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await firstValueFrom(this.http.post('/api/profile/delete', { password: this.password }));
      try { localStorage.removeItem('coach.callConsent'); } catch { /* stockage indisponible */ }
      this.auth.logout();
    } catch (e) {
      this.deleteError.set(apiError(e));
    } finally {
      this.deleting.set(false);
    }
  }
}
