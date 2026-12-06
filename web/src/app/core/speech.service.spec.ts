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
});
