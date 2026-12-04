import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { appGuard, guestGuard, onboardingGuard } from './guards';
import { Profile } from './models';

const profile = (onboardingDone: boolean): Profile => ({
  id: '1', email: 'a@example.test', displayName: 'A', nativeLanguage: 'fr', targetLanguage: 'en',
  level: 'A2', goal: null, isPremium: false, onboardingDone,
});

describe('guards', () => {
  let current: Profile | null;

  beforeEach(() => {
    current = null;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ensureProfile: () => Promise.resolve(current) } },
      ],
    });
  });

  const run = (guard: typeof appGuard) =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Promise<boolean | UrlTree>;
  const url = (r: boolean | UrlTree) => (r instanceof UrlTree ? TestBed.inject(Router).serializeUrl(r) : r);

  it('envoie un visiteur non connecté vers la connexion', async () => {
    expect(url(await run(appGuard))).toBe('/login');
    expect(url(await run(onboardingGuard))).toBe('/login');
    expect(url(await run(guestGuard))).toBeTrue();
  });

  it('envoie un utilisateur sans profil complet vers la fiche de profil', async () => {
    current = profile(false);
    expect(url(await run(appGuard))).toBe('/onboarding');
    expect(url(await run(onboardingGuard))).toBeTrue();
  });

  it('laisse passer un utilisateur prêt et l’éloigne de la page de connexion', async () => {
    current = profile(true);
    expect(url(await run(appGuard))).toBeTrue();
    expect(url(await run(guestGuard))).toBe('/aujourdhui');
  });
});
