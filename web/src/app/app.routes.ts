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
  { path: '**', redirectTo: '' },
];
