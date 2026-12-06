import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SpeechService } from './speech.service';

describe('SpeechService (voix naturelle)', () => {
  let speech: SpeechService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    speech = TestBed.inject(SpeechService);
    backend = TestBed.inject(HttpTestingController);
    spyOn(HTMLMediaElement.prototype, 'play').and.returnValue(Promise.resolve());
  });

  afterEach(() => {
    speech.stopSpeaking();
    backend.verify();
  });

  it('relancer la lecture pendant le chargement ne redemande pas la même phrase au serveur', async () => {
    speech.speak('One coffee, please.', 'en');
    speech.speak('One coffee, please.', 'en');
    speech.speak('One coffee, please.', 'en');

    const requests = backend.match('/api/speech/speak');
    expect(requests.length).toBe(1);
    requests[0].flush(new Blob([new Uint8Array(44)], { type: 'audio/wav' }));
    await new Promise(r => setTimeout(r));

    // Phrase déjà reçue : rejouée sans nouvelle requête.
    speech.speak('One coffee, please.', 'en');
    await new Promise(r => setTimeout(r));
    backend.expectNone('/api/speech/speak');
  });

  it('des phrases différentes sont demandées chacune', () => {
    speech.speak('Good morning.', 'en');
    speech.speak('Good evening.', 'en');
    expect(backend.match('/api/speech/speak').length).toBe(2);
  });

  describe('quand la voix du serveur échoue', () => {
    const fail = async (text: string) => {
      speech.speak(text, 'en');
      backend.expectOne('/api/speech/speak').flush(new Blob(['{}']), { status: 503, statusText: 'Voix indisponible' });
      await new Promise(r => setTimeout(r));
    };

    beforeEach(() => {
      if (globalThis.speechSynthesis) spyOn(globalThis.speechSynthesis, 'speak'); // la voix du navigateur, sans son
    });

    it('un échec isolé ne lit que cette phrase avec la voix du navigateur : la suivante redemande la voix naturelle', async () => {
      await fail('One coffee, please.');

      speech.speak('Two teas, please.', 'en');
      expect(backend.match('/api/speech/speak').length).toBe(1);
    });

    it('des échecs de suite font patienter avant de redemander, puis la voix naturelle revient', async () => {
      const now = Date.now();
      spyOn(Date, 'now').and.callFake(() => now);
      await fail('One coffee, please.');
      await fail('Two teas, please.');

      speech.speak('Three waters, please.', 'en'); // en pause : voix du navigateur, sans requête
      expect(backend.match('/api/speech/speak').length).toBe(0);

      (Date.now as jasmine.Spy).and.callFake(() => now + 31_000);
      speech.speak('Four juices, please.', 'en');
      expect(backend.match('/api/speech/speak').length).toBe(1);
    });
  });
});
