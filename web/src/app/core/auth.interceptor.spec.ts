import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  const token = signal<string | null>('jeton-123');
  const logout = jasmine.createSpy('logout');

  beforeEach(() => {
    token.set('jeton-123');
    logout.calls.reset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { token, logout } },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('ajoute le jeton aux appels de l’API', () => {
    http.get('/api/profile').subscribe();
    expect(backend.expectOne('/api/profile').request.headers.get('Authorization')).toBe('Bearer jeton-123');
  });

  it('n’envoie pas le jeton à un autre site', () => {
    http.get('https://example.test/data').subscribe();
    expect(backend.expectOne('https://example.test/data').request.headers.has('Authorization')).toBeFalse();
  });

  it('déconnecte quand le jeton est refusé (expiré)', () => {
    http.get('/api/profile').subscribe({ error: () => {} });
    backend.expectOne('/api/profile').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(logout).toHaveBeenCalled();
  });

  it('ne déconnecte pas sur un mauvais mot de passe', () => {
    http.post('/api/auth/login', {}).subscribe({ error: () => {} });
    backend.expectOne('/api/auth/login').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(logout).not.toHaveBeenCalled();
  });
});
