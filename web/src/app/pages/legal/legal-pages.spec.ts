import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LegalInfo } from '../../core/legal';
import { NoticePage } from './notice.page';
import { PrivacyPage } from './privacy.page';

const info = (over: Partial<LegalInfo> = {}): LegalInfo => ({
  publisherName: null, publisherStatus: null, publisherAddress: null, siret: null,
  contactEmail: null, publicationDirector: null,
  hostName: null, hostAddress: null, hostPhone: null, hostCountry: null,
  termsVersion: '2026-12-02', inactiveAccountDays: 730, ...over,
});

describe('Pages légales', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  function render<T>(component: Type<T>, legal: LegalInfo) {
    const fixture = TestBed.createComponent(component);
    http.expectOne('/api/legal').flush(legal);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('la politique dit clairement que le partenaire est une IA et donne le contact', () => {
    const el = render(PrivacyPage, info({ contactEmail: 'contact@exemple.fr' }));
    expect(el.textContent).toContain('intelligence artificielle');
    expect(el.querySelector('a[href="mailto:contact@exemple.fr"]')).not.toBeNull();
    expect(el.textContent).toContain('2 ans');
    expect(el.querySelector('a[href="https://www.cnil.fr/fr/plaintes"]')).not.toBeNull();
  });

  it('les champs non renseignés sont signalés au lieu d’être vides', () => {
    const el = render(NoticePage, info());
    expect(el.textContent).toContain('[à renseigner]');
  });

  it('un éditeur particulier sans adresse publiée reste anonyme (LCEN)', () => {
    const el = render(NoticePage, info({ publisherStatus: 'Particulier', hostName: 'Hébergeur', hostAddress: '1 rue X' }));
    expect(el.textContent).toContain('communiquées à l’hébergeur');
    expect(el.textContent).toContain('Hébergeur');
  });
});
