import { Routes } from '@angular/router';
import { appGuard, guestGuard, onboardingGuard } from './core/guards';

export const routes: Routes = [
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: 'onboarding', canActivate: [onboardingGuard], loadComponent: () => import('./pages/onboarding.page').then(m => m.OnboardingPage) },
  { path: 'coach', canActivate: [appGuard], loadComponent: () => import('./pages/coach.page').then(m => m.CoachPage) },
  { path: '', pathMatch: 'full', redirectTo: 'coach' },
  { path: '**', redirectTo: 'coach' },
];
