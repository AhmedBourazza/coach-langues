import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CallService } from './call';

/** Accès aux réactions internes de l'appel (messages du serveur, micro, lecture de la voix). */
interface Inside {
  onServerMessage(msg: unknown): void;
  trackVoice(level: number, ms: number): void;
  partnerVoiceStarts(): void;
  playbackDrained(): void;
}

describe('CallService (tour de parole)', () => {
  let call: CallService;
  const inside = () => call as unknown as Inside;
  const server = (msg: unknown) => inside().onServerMessage(msg);

  /** La voix du partenaire commence, puis toute la voix reçue a été jouée. */
  const partnerSays = () => { inside().partnerVoiceStarts(); call.partnerSpeaking.set(true); };
  const playbackEnds = () => inside().playbackDrained();

  /** L'apprenant parle (deux envois au-dessus du seuil), puis se tait assez longtemps pour une pause. */
  const learnerSpeaksThenPauses = () => {
    inside().trackVoice(0.3, 100);
    jasmine.clock().tick(100);
    inside().trackVoice(0.3, 100);
    expect(call.phase()).toBe('you-speaking');
    jasmine.clock().tick(300);
    inside().trackVoice(0, 100);
  };

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 0, 1, 12));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    call = TestBed.inject(CallService);
    call.state.set('live');
  });

  afterEach(() => {
    call.close();
    jasmine.clock().uninstall();
  });

  it('à l\'ouverture, le partenaire prépare sa première réplique et le micro reste ouvert', () => {
    server({ type: 'ready', maxSeconds: 600, patienceMs: 1200 });

    expect(call.phase()).toBe('partner-thinking');
    expect(call.micPaused()).toBeFalse();
    expect(call.patienceMs()).toBe(1200);
  });

  it('pendant que le partenaire parle, le micro est en pause : il ne peut pas être interrompu', () => {
    server({ type: 'ready', maxSeconds: 600 });
    partnerSays();

    expect(call.phase()).toBe('partner-speaking');
    expect(call.micPaused()).toBeTrue();
  });

  it('entre deux phrases la parole reste au partenaire ; elle revient après sa dernière phrase et un court délai', () => {
    server({ type: 'thinking' });
    partnerSays();
    playbackEnds();
    jasmine.clock().tick(1000);
    expect(call.phase()).toBe('partner-speaking'); // la phrase suivante peut encore arriver

    partnerSays();
    server({ type: 'listening' }); // tout est envoyé, la voix finit de se lire
    expect(call.phase()).toBe('partner-speaking');
    playbackEnds();
    expect(call.phase()).toBe('partner-speaking'); // fin de l'écho dans la pièce
    jasmine.clock().tick(300);
    expect(call.phase()).toBe('your-turn');
    expect(call.micPaused()).toBeFalse();
  });

  it('l\'apprenant parle, fait une pause, puis la réponse est attendue après le silence prévu', () => {
    server({ type: 'ready', maxSeconds: 600, patienceMs: 1000 });
    server({ type: 'listening' });
    expect(call.phase()).toBe('your-turn');

    learnerSpeaksThenPauses();
    expect(call.phase()).toBe('you-pausing');
    jasmine.clock().tick(800);
    expect(call.phase()).toBe('partner-thinking');

    server({ type: 'thinking' });
    expect(call.phase()).toBe('partner-thinking');
  });

  it('s\'il reprend sa phrase pendant la pause, la parole lui reste', () => {
    learnerSpeaksThenPauses();
    jasmine.clock().tick(300);
    inside().trackVoice(0.3, 100);
    jasmine.clock().tick(100);
    inside().trackVoice(0.3, 100);
    jasmine.clock().tick(2000);
    expect(call.phase()).toBe('you-speaking');
  });

  it('un bruit pris pour de la parole : le serveur rend la parole et c\'est de nouveau à l\'apprenant', () => {
    learnerSpeaksThenPauses();
    jasmine.clock().tick(1000);
    expect(call.phase()).toBe('partner-thinking');

    server({ type: 'listening' });
    expect(call.phase()).toBe('your-turn');
  });

  it('si le signal de fin se perd, la parole revient quand même à l\'apprenant', () => {
    server({ type: 'thinking' });
    partnerSays();
    playbackEnds();
    jasmine.clock().tick(5000);
    expect(call.phase()).toBe('your-turn');
  });

  it('micro coupé quand c\'est à lui : l\'état le dit', () => {
    call.toggleMute();
    expect(call.phase()).toBe('muted');
  });

  it('en fin d\'appel, le micro se coupe et le bilan attend les dernières corrections', () => {
    server({ type: 'ready', maxSeconds: 600 });
    server({ type: 'turn', learner: 'I want eat a pizza', partner: 'Sure!', learnerMessageId: 'a', checking: true });
    server({ type: 'listening' });
    server({ type: 'closing' });

    expect(call.phase()).toBe('closing');
    expect(call.state()).toBe('live');
    expect(call.lines()[0].review.state).toBe('checking');
    jasmine.clock().tick(6000); // le serveur relit encore : pas de fin forcée trop tôt
    expect(call.state()).toBe('live');

    server({ type: 'correction', messageId: 'a', corrections: [{ original: 'want eat', corrected: 'want to eat', explanation: '', kind: 'error' }] });
    server({ type: 'ended', reason: 'hangup', seconds: 42 });
    expect(call.state()).toBe('ended');
    expect(call.closing()).toBeFalse();
    expect(call.report().mistakesTotal).toBe(1);
  });

  it('sans réponse du serveur après « closing », l\'appel se termine quand même', () => {
    server({ type: 'closing' });
    jasmine.clock().tick(12000);
    expect(call.state()).toBe('ended');
  });

  it('le bilan compte les phrases relues, sans faute, et toutes les fautes', () => {
    server({ type: 'turn', learner: 'I want eat a pizza', partner: 'Sure!', learnerMessageId: 'a', checking: true });
    server({ type: 'turn', learner: 'Yes', partner: 'Great.', learnerMessageId: 'b', checking: false });
    server({ type: 'turn', learner: 'I would like a water', partner: 'Here.', learnerMessageId: 'c', checking: true });
    server({ type: 'turn', learner: 'Thank you very much', partner: 'Bye!', learnerMessageId: 'd', checking: true });
    server({ type: 'turn', learner: 'He go to school yesterday', partner: 'Oh?', learnerMessageId: 'e', checking: true });
    const fix = (original: string, corrected: string) => ({ original, corrected, explanation: '', kind: 'error' });
    server({ type: 'correction', messageId: 'a', corrections: [fix('want eat', 'want to eat')] });
    server({ type: 'correction', messageId: 'c', corrections: [] });
    server({ type: 'correction', messageId: 'd', corrections: [], skipped: true });
    server({ type: 'correction', messageId: 'e', corrections: [fix('He go', 'He went'), fix('go to', 'went to'), fix('yesterday', 'yesterday')] });

    const r = call.report();
    expect(r.sentences).toBe(5);
    expect(r.reviewed).toBe(3);  // « Yes » est trop court, « Thank you very much » n'a pas pu être relue
    expect(r.clean).toBe(1);
    expect(r.mistakesTotal).toBe(4);
    expect(r.mistakes.length).toBe(3); // les trois premières à redire, les autres dans la conversation
  });

  it('le fil suit la correction de chaque phrase : en cours, à revoir, sans faute, ou abandonnée', () => {
    server({ type: 'turn', learner: 'I want eat a pizza', partner: 'Sure!', learnerMessageId: 'a', checking: true });
    server({ type: 'turn', learner: 'Yes', partner: 'Great.', learnerMessageId: 'b', checking: false });
    server({ type: 'turn', learner: 'I would like a water', partner: 'Here you go.', learnerMessageId: 'c', checking: true });
    server({ type: 'turn', learner: 'Thank you very much', partner: 'Bye!', learnerMessageId: 'd', checking: true });

    let learner = call.lines().filter(l => l.who === 'learner');
    expect(learner.map(l => l.review.state)).toEqual(['checking', 'none', 'checking', 'checking']);
    expect(call.lines().map(l => l.who)).toEqual(['learner', 'partner', 'learner', 'partner', 'learner', 'partner', 'learner', 'partner']);

    server({ type: 'correction', messageId: 'a', corrections: [{ original: 'want eat', corrected: 'want to eat', explanation: '', kind: 'error' }] });
    server({ type: 'correction', messageId: 'c', corrections: [] });
    server({ type: 'correction', messageId: 'd', corrections: [], skipped: true });

    learner = call.lines().filter(l => l.who === 'learner');
    expect(learner.map(l => l.review.state)).toEqual(['fixed', 'none', 'clean', 'none']);
    const fixed = learner[0].review;
    expect(fixed.state === 'fixed' && fixed.first.corrected).toBe('want to eat');
  });
});
