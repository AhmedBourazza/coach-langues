import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

// Les dépendances sont injectées AVANT tout `await` : après une attente, Angular n'est plus
// dans le contexte d'injection et `inject()` échoue (erreur NG0203).

/** Page réservée aux utilisateurs connectés ayant terminé l'onboarding. */
export const appGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const profile = await inject(AuthService).ensureProfile();
  if (!profile) return router.parseUrl('/login');
  if (!profile.onboardingDone) return router.parseUrl('/onboarding');
  return true;
};

/** Page d'onboarding : connecté obligatoire. */
export const onboardingGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const profile = await inject(AuthService).ensureProfile();
  return profile ? true : router.parseUrl('/login');
};

/** Page de connexion : redirige si déjà connecté. */
export const guestGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const profile = await inject(AuthService).ensureProfile();
  return profile ? router.parseUrl('/aujourdhui') : true;
};
