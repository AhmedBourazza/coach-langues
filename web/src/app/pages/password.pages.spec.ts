import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { I18n } from '../core/i18n';
import { sceneImage, sceneSrcset } from '../core/scenes';
import { ForgotPasswordPage, ResetPasswordPage, readToken } from './password.pages';

describe('Jeton de réinitialisation', () => {
  it('lit le jeton dans le fragment, jamais ailleurs', () => {
    expect(readToken('token=abc.123.def')).toBe('abc.123.def');
    expect(readToken('autre=1&token=xyz')).toBe('xyz');
    expect(readToken(null)).toBe('');
    expect(readToken('')).toBe('');
  });
});

// Chaque test de ce bloc appelle setup() : il a son propre TestBed et son propre contrôleur HTTP,
// quel que soit l'ordre (aléatoire) d'exécution.
describe('Mot de passe oublié et nouveau mot de passe', () => {
  let http: HttpTestingController;

  function setup(route: { fragment?: string | null; email?: string }) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: {
          fragment: of(route.fragment ?? null),
          snapshot: { queryParamMap: convertToParamMap(route.email ? { email: route.email } : {}) },
        } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(I18n).set('fr');
  }

  afterEach(() => {
    // La langue est gardée dans localStorage : on la remet en anglais même si verify() échoue,
    // pour ne pas changer les autres tests.
    try { http.verify(); }
    finally { TestBed.inject(I18n).set('en'); }
  });

  async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('retire le jeton de la barre d’adresse dès qu’il est lu', () => {
    setup({ fragment: 'token=jeton-secret' });
    const replace = spyOn(history, 'replaceState');
    const fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.detectChanges();
    expect(fixture.componentInstance.token).toBe('jeton-secret');
    expect(replace).toHaveBeenCalled();
    expect(String(replace.calls.mostRecent().args[2])).not.toContain('jeton-secret');
  });

  it('sans jeton : explique et propose un nouveau lien, sans formulaire', () => {
    setup({ fragment: null });
    const fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('incomplet');
    expect(el.querySelector('a[href="/mot-de-passe-oublie"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();
  });

  it('deux mots de passe différents : aucun envoi au serveur', async () => {
    setup({ fragment: 'token=t' });
    spyOn(history, 'replaceState');
    const fixture = TestBed.createComponent(ResetPasswordPage);
    const page = fixture.componentInstance;
    page.password = 'une phrase assez longue';
    page.confirm = 'une autre phrase';
    await page.submit();
    fixture.detectChanges();
    expect(page.mismatch()).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('différents');
    // http.verify() (afterEach) échoue si une requête est partie.
  });

  it('lien expiré : message du serveur et lien pour en demander un autre', async () => {
    setup({ fragment: 'token=t' });
    spyOn(history, 'replaceState');
    const fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.password = page.confirm = 'une phrase assez longue';
    const done = page.submit();
    const req = http.expectOne('/api/auth/reset-password');
    expect(req.request.body).toEqual({ token: 't', password: 'une phrase assez longue' });
    req.flush({ message: 'Lien invalide, expiré ou déjà utilisé.', code: 'invalid_link' }, { status: 400, statusText: 'Bad Request' });
    await done;
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('expiré');
    expect(page.linkInvalid()).toBeTrue();
    expect(el.querySelector('a.link[href="/mot-de-passe-oublie"]')).not.toBeNull();
  });

  it('mot de passe oublié : reprend l’email saisi et confirme l’envoi sans dire si le compte existe', async () => {
    setup({ email: 'lea@exemple.fr' });
    const fixture = TestBed.createComponent(ForgotPasswordPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.email).toBe('lea@exemple.fr');
    const done = page.submit();
    const req = http.expectOne('/api/auth/forgot-password');
    expect(req.request.body).toEqual({ email: 'lea@exemple.fr' });
    req.flush({ message: 'ok' }, { status: 202, statusText: 'Accepted' });
    await done;
    await settle(fixture);
    const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
    expect(status?.textContent).toContain('lea@exemple.fr');
  });
});

describe('Photos des scènes', () => {
  it('propose des versions réduites au navigateur, avec la largeur réelle de l’originale', () => {
    expect(sceneImage('small-talk')).toBe('images/cafe.webp');
    expect(sceneSrcset('small-talk')).toBe('images/cafe-320.webp 320w, images/cafe-640.webp 640w, images/cafe.webp 1536w');
    expect(sceneSrcset('scene-inconnue')).toContain('images/friends-320.webp 320w');
    expect(sceneImage('scene-inconnue')).toBe('images/friends.webp');
  });
});
