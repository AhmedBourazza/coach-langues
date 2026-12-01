import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { apiError } from '../core/models';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <section class="card auth">
      <h1>{{ mode() === 'login' ? 'Bon retour !' : 'Crée ton compte' }}</h1>
      <p class="muted">Pratique une langue en conversation avec un coach IA.</p>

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
          {{ loading() ? '…' : mode() === 'login' ? 'Se connecter' : 'Créer mon compte' }}
        </button>
      </form>

      <button class="link" type="button" (click)="toggle()">
        {{ mode() === 'login' ? 'Pas encore de compte ? Inscris-toi' : 'Déjà un compte ? Connecte-toi' }}
      </button>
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
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/scenarios' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
