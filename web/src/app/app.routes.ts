import { Routes } from '@angular/router';
import { appGuard, guestGuard, onboardingGuard } from './core/guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home.page').then(m => m.HomePage) },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: 'onboarding', canActivate: [onboardingGuard], loadComponent: () => import('./pages/onboarding.page').then(m => m.OnboardingPage) },
  { path: 'scenes', canActivate: [appGuard], loadComponent: () => import('./pages/scenes.page').then(m => m.ScenesPage) },
  { path: 'scene/:id', canActivate: [appGuard], loadComponent: () => import('./pages/scene.page').then(m => m.ScenePage) },
  { path: 'coach', redirectTo: 'scenes' }, // ancienne adresse
  { path: 'vocabulaire', canActivate: [appGuard], loadComponent: () => import('./pages/vocabulary.page').then(m => m.VocabularyPage) },
  { path: 'compte', canActivate: [onboardingGuard], loadComponent: () => import('./pages/account.page').then(m => m.AccountPage) },
  // Pages légales : accessibles à tous, connecté ou non.
  { path: 'confidentialite', title: 'Confidentialité — Réplique', loadComponent: () => import('./pages/legal/privacy.page').then(m => m.PrivacyPage) },
  { path: 'conditions', title: 'Conditions d’utilisation — Réplique', loadComponent: () => import('./pages/legal/terms.page').then(m => m.TermsPage) },
  { path: 'mentions-legales', title: 'Mentions légales — Réplique', loadComponent: () => import('./pages/legal/notice.page').then(m => m.NoticePage) },
  { path: '**', redirectTo: '' },
];
