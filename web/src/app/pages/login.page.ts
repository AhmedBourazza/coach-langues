import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { apiError } from '../core/models';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="auth-page">
      <div class="poster">
        <div>
          <p class="poster-quote">Donne la<br /><span>réplique.</span></p>
          <p>Des scènes du quotidien, dans la langue que tu apprends.</p>
        </div>
        <div class="poster-scenes" aria-hidden="true">
          <span>Le restaurant</span><span>L'hôtel</span><span>L'entretien</span><span>Le médecin</span><span>La réclamation</span>
        </div>
      </div>

      <div class="auth-form">
      <span class="eyebrow">{{ mode() === 'login' ? 'Entrée des artistes' : 'Gratuit' }}</span>
      <h1>{{ mode() === 'login' ? 'Bon retour en scène.' : 'Monte sur scène.' }}</h1>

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

        @if (mode() === 'register') {
          <label class="check">
            <input type="checkbox" name="acceptTerms" [(ngModel)]="acceptTerms" required />
            <span>J’ai 15 ans ou plus et j’accepte les <a routerLink="/conditions" target="_blank">conditions d’utilisation</a>.
              J’ai lu la <a routerLink="/confidentialite" target="_blank">politique de confidentialité</a>.</span>
          </label>
          <p class="muted small">Tes partenaires de scène sont joués par une intelligence artificielle.</p>
        }

        @if (error()) { <p class="error">{{ error() }}</p> }

        <button class="primary" type="submit" [disabled]="loading() || f.invalid || (mode() === 'register' && !acceptTerms)">
          {{ loading() ? '…' : mode() === 'login' ? 'Entrer en scène' : 'Créer mon compte' }}
        </button>
      </form>

      <button class="link" type="button" (click)="toggle()">
        {{ mode() === 'login' ? 'Créer un compte' : 'J’ai déjà un compte' }}
      </button>
      </div>
    </section>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  // /login?mode=register ouvre directement l'inscription (liens « Commencer » de l'accueil).
  mode = signal<'login' | 'register'>(
    inject(ActivatedRoute).snapshot.queryParamMap.get('mode') === 'register' ? 'register' : 'login');
  loading = signal(false);
  error = signal<string | null>(null);
  email = '';
  password = '';
  displayName = '';
  acceptTerms = false;

  toggle() {
    this.mode.update(m => (m === 'login' ? 'register' : 'login'));
    this.error.set(null);
  }

  async submit() {
    this.loading.set(true);
    this.error.set(null);
    try {
      if (this.mode() === 'login') await this.auth.login(this.email, this.password);
      else await this.auth.register(this.email, this.password, this.displayName, this.acceptTerms);
      this.router.navigateByUrl(this.auth.profile()?.onboardingDone ? '/scenes' : '/onboarding');
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.loading.set(false);
    }
  }
}
