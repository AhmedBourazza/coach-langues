import { Routes } from '@angular/router';
import { appGuard, guestGuard, onboardingGuard } from './core/guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home.page').then(m => m.HomePage) },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: 'onboarding', canActivate: [onboardingGuard], loadComponent: () => import('./pages/onboarding.page').then(m => m.OnboardingPage) },
  { path: 'parcours', canActivate: [appGuard], loadComponent: () => import('./pages/path.page').then(m => m.PathPage) },
  { path: 'parcours/:id', canActivate: [appGuard], loadComponent: () => import('./pages/unit.page').then(m => m.UnitPage) },
  { path: 'scenes', canActivate: [appGuard], loadComponent: () => import('./pages/scenes.page').then(m => m.ScenesPage) },
  { path: 'scene/:id', canActivate: [appGuard], loadComponent: () => import('./pages/scene.page').then(m => m.ScenePage) },
  { path: 'coach', redirectTo: 'scenes' }, // ancienne adresse
  { path: 'vocabulaire', canActivate: [appGuard], loadComponent: () => import('./pages/vocabulary.page').then(m => m.VocabularyPage) },
  { path: 'profil', canActivate: [appGuard], loadComponent: () => import('./pages/profile.page').then(m => m.ProfilePage) },
  { path: 'compte', redirectTo: 'profil' }, // ancienne adresse
  // Pages légales : accessibles à tous, connecté ou non.
  { path: 'confidentialite', data: { doc: 'privacy' }, loadComponent: () => import('./pages/legal/privacy.page').then(m => m.LegalDocPage) },
  { path: 'conditions', data: { doc: 'terms' }, loadComponent: () => import('./pages/legal/privacy.page').then(m => m.LegalDocPage) },
  { path: 'mentions-legales', loadComponent: () => import('./pages/legal/notice.page').then(m => m.NoticePage) },
  { path: '**', redirectTo: '' },
];
