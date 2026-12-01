import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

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
  const profile = await inject(AuthService).ensureProfile();
  return profile ? true : inject(Router).parseUrl('/login');
};

/** Page de connexion : redirige si déjà connecté. */
export const guestGuard: CanActivateFn = async () => {
  const profile = await inject(AuthService).ensureProfile();
  return profile ? inject(Router).parseUrl('/scenarios') : true;
};
