import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { appGuard, guestGuard, onboardingGuard } from './core/guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/home.page').then(m => m.HomePage) },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: 'onboarding', canActivate: [onboardingGuard], loadComponent: () => import('./pages/onboarding.page').then(m => m.OnboardingPage) },
  { path: 'aujourdhui', canActivate: [appGuard], loadComponent: () => import('./pages/oral.page').then(m => m.OralPage) },
  { path: 'oral', redirectTo: 'aujourdhui' },
  { path: 'jeux', canActivate: [appGuard], loadComponent: () => import('./pages/games.page').then(m => m.GamesPage) },
  { path: 'jeux/interprete', canActivate: [appGuard], loadComponent: () => import('./pages/game-interpreter.page').then(m => m.GameInterpreterPage) },
  { path: 'jeux/repete', canActivate: [appGuard], loadComponent: () => import('./pages/game-shadowing.page').then(m => m.GameShadowingPage) },
  { path: 'jeux/detective', canActivate: [appGuard], loadComponent: () => import('./pages/game-detective.page').then(m => m.GameDetectivePage) },
  { path: 'jeux/messagerie', canActivate: [appGuard], loadComponent: () => import('./pages/game-voicemail.page').then(m => m.GameVoicemailPage) },
  { path: 'jeux/course', redirectTo: 'jeux/messagerie' }, // ancienne Course de mots, remplacée
  { path: 'jeux/qui-suis-je', canActivate: [appGuard], loadComponent: () => import('./pages/game-whoami.page').then(m => m.GameWhoAmIPage) },
  { path: 'jeux/devine', canActivate: [appGuard], loadComponent: () => import('./pages/game-describe.page').then(m => m.GameDescribePage) },
  { path: 'jeux/histoire', canActivate: [appGuard], loadComponent: () => import('./pages/game-story.page').then(m => m.GameStoryPage) },
  { path: 'scenes', canActivate: [appGuard], loadComponent: () => import('./pages/scenes.page').then(m => m.ScenesPage) },
  { path: 'scene/:id', canActivate: [appGuard], loadComponent: () => import('./pages/scene.page').then(m => m.ScenePage) },
  { path: 'coach', redirectTo: 'scenes' }, // ancienne adresse
  // Préparation au TOEIC Listening & Reading : un accueil et quatre espaces (Profil, Apprendre, Pratiquer, Se tester).
  { path: 'toeic', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-home.page').then(m => m.ToeicHomePage) },
  { path: 'toeic/profil', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-profile.page').then(m => m.ToeicProfilePage) },
  { path: 'toeic/apprendre', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-learn.page').then(m => m.ToeicLearnPage) },
  { path: 'toeic/apprendre/:part', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-learn.page').then(m => m.ToeicPartPage) },
  { path: 'toeic/lecon/:id', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-lesson.page').then(m => m.ToeicLessonPage) },
  { path: 'toeic/grammaire', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-grammar.page').then(m => m.ToeicGrammarPage) },
  { path: 'toeic/grammaire/:id', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-grammar.page').then(m => m.ToeicGrammarSheetPage) },
  { path: 'toeic/examen', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-guide.page').then(m => m.ToeicGuidePage) },
  { path: 'toeic/pratiquer', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-practice.page').then(m => m.ToeicPracticePage) },
  { path: 'toeic/se-tester', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-test.page').then(m => m.ToeicTestPage) },
  { path: 'toeic/diagnostic', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-placement.page').then(m => m.ToeicPlacementPage) },
  { path: 'toeic/seance/:id', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-session.page').then(m => m.ToeicSessionPage) },
  { path: 'toeic/resultat/:id', canActivate: [appGuard], loadComponent: () => import('./toeic/toeic-result.page').then(m => m.ToeicResultPage) },
  // Anciennes adresses du module : elles mènent à l'espace qui les remplace (paramètres conservés).
  { path: 'toeic/niveau', redirectTo: 'toeic/profil' },
  { path: 'toeic/statistiques', redirectTo: 'toeic/profil' },
  { path: 'toeic/parcours', redirectTo: 'toeic/apprendre' },
  { path: 'toeic/entrainement', redirectTo: 'toeic/pratiquer' },
  { path: 'toeic/revision', redirectTo: () => inject(Router).createUrlTree(['/toeic/pratiquer'], { queryParams: { ref: 'review' } }) },
  { path: 'toeic/examens', redirectTo: 'toeic/se-tester' },
  { path: 'vocabulaire', canActivate: [appGuard], loadComponent: () => import('./pages/vocabulary.page').then(m => m.VocabularyPage) },
  { path: 'profil', canActivate: [appGuard], loadComponent: () => import('./pages/profile.page').then(m => m.ProfilePage) },
  { path: 'compte', redirectTo: 'profil' }, // ancienne adresse
  // Lien de vérification reçu par email : accessible connecté ou non.
  { path: 'verifier-email', loadComponent: () => import('./pages/verify-email.page').then(m => m.VerifyEmailPage) },
  // Pages légales : accessibles à tous, connecté ou non.
  { path: 'confidentialite', data: { doc: 'privacy' }, loadComponent: () => import('./pages/legal/privacy.page').then(m => m.LegalDocPage) },
  { path: 'conditions', data: { doc: 'terms' }, loadComponent: () => import('./pages/legal/privacy.page').then(m => m.LegalDocPage) },
  { path: 'mentions-legales', loadComponent: () => import('./pages/legal/notice.page').then(m => m.NoticePage) },
  // Mot de passe oublié : accessibles sans connexion (le lien reçu par email ouvre une session).
  { path: 'mot-de-passe-oublie', loadComponent: () => import('./pages/password.pages').then(m => m.ForgotPasswordPage) },
  { path: 'nouveau-mot-de-passe', loadComponent: () => import('./pages/password.pages').then(m => m.ResetPasswordPage) },
  // Adresse inconnue : vraie page 404 (le serveur renvoie toujours index.html, le routeur décide).
  { path: '**', loadComponent: () => import('./pages/password.pages').then(m => m.NotFoundPage) },
];
