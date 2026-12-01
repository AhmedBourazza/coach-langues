import { Routes } from '@angular/router';
import { appGuard, guestGuard, onboardingGuard } from './core/guards';

export const routes: Routes = [
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: 'onboarding', canActivate: [onboardingGuard], loadComponent: () => import('./pages/onboarding.page').then(m => m.OnboardingPage) },
  { path: 'scenarios', canActivate: [appGuard], loadComponent: () => import('./pages/scenarios.page').then(m => m.ScenariosPage) },
  { path: 'sessions/:id', canActivate: [appGuard], loadComponent: () => import('./pages/chat.page').then(m => m.ChatPage) },
  { path: '', pathMatch: 'full', redirectTo: 'scenarios' },
  { path: '**', redirectTo: 'scenarios' },
];
