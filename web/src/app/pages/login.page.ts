import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { apiError } from '../core/models';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <section class="auth-page">
      <div class="poster">
        <div>
          <span class="eyebrow">Répétition générale · tous les jours</span>
          <p class="poster-quote">Donne la<br /><span>réplique.</span></p>
          <p>Joue des scènes de la vie réelle dans la langue que tu apprends. Ton partenaire te répond,
            corrige tes phrases au stylo rouge et note les mots à retenir.</p>
        </div>
        <div class="poster-scenes" aria-hidden="true">
          <span>Le restaurant</span><span>L'hôtel</span><span>L'entretien</span><span>Le médecin</span><span>La réclamation</span>
        </div>
      </div>

      <div class="auth-form">
      <span class="eyebrow">{{ mode() === 'login' ? 'Entrée des artistes' : 'Nouvelle audition' }}</span>
      <h1>{{ mode() === 'login' ? 'Bon retour en scène.' : 'Monte sur scène.' }}</h1>
      <p class="muted">{{ mode() === 'login' ? 'Reprends tes répétitions là où tu les as laissées.' : 'Crée ton compte, c’est gratuit.' }}</p>

      <form (ngSubmit)="submit()" #f="ngForm">
        @if (mode() === 'register') {
          <label>Prénom
            <input name="displayName" [(ngModel)]="displayName" required maxlength="50" autocomplete="given-name" />
          </label>
        }
        <label>Email
          <input name="email" type="email" [(ngModel)]="email" required autocomplete="email" />
        </label>
        <label>Mot de passe
          <input name="password" type="password" [(ngModel)]="password" required minlength="8"
                 [autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'" />
        </label>

        @if (error()) { <p class="error">{{ error() }}</p> }

        <button class="primary" type="submit" [disabled]="loading() || f.invalid">
          {{ loading() ? '…' : mode() === 'login' ? 'Entrer en scène' : 'Créer mon compte' }}
        </button>
      </form>

      <button class="link" type="button" (click)="toggle()">
        {{ mode() === 'login' ? 'Pas encore de compte ? Inscris-toi' : 'Déjà un compte ? Connecte-toi' }}
      </button>
      </div>
    </section>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  mode = signal<'login' | 'register'>('login');
  loading = signal(false);
  error = signal<string | null>(null);
  email = '';
  password = '';
  displayName = '';

  toggle() {
    this.mode.update(m => (m === 'login' ? 'register' : 'login'));
    this.error.set(null);
  }

  async submit() {
    this.loading.set(true);
    this.error.set(null);
    try {
      if (this.mode() === 'login') await this.auth.login(this.email, this.password);
      else await this.auth.register(this.email, this.password, this.displayName);
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/coach' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
