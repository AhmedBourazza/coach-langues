import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { I18n } from '../core/i18n';
import { ToeicAudio } from './toeic-audio';
import { ToeicItemComponent } from './toeic-item.component';
import { ToeicSessionPage } from './toeic-session.page';
import { AnswerView, AttemptView, Direction, ItemView, ToeicService, answerKey } from './toeic';

const part2: ItemView = {
  id: 'p2-01', part: 2, difficulty: 1, topic: 'offices', kind: null, photo: null, text: null, passages: null, graphic: null,
  segments: ['gb-m', 'us-w', 'us-w', 'us-w'], questions: [{ index: 0, prompt: null, options: null, optionCount: 3 }], generated: false,
};
const part5: ItemView = {
  id: 'p5-01', part: 5, difficulty: 2, topic: 'offices', kind: null, photo: null, text: 'The printer ____ on the second floor.', passages: null,
  graphic: null, segments: [], questions: [{ index: 0, prompt: null, options: ['is located', 'locating', 'locate', 'location'], optionCount: 4 }],
  generated: true,
};
const reveal = (answer: number) => ({
  index: 0, answer, options: ['In the meeting room.', 'Yes, I met him.', 'At three o’clock.'], explanation: 'Where → un lieu.',
  why: [null, 'Répond oui/non à une question en Where.', 'Donne une heure, pas un lieu.'], skill: 'qr-wh', tip: 'Écoute le premier mot.',
});

class FakeAudio {
  state = signal<'idle' | 'loading' | 'playing' | 'error'>('idle');
  current = signal<{ itemId: string; segment: number } | null>(null);
  browserVoice = signal(false);
  failure = signal<{ itemId: string; reason: 'voice' | 'audio' } | null>(null);
  played: string[] = [];
  /** Sans voix anglaise : la lecture échoue comme dans un navigateur qui n'en a pas. */
  noVoice = false;
  play(item: ItemView) {
    this.played.push(item.id);
    if (this.noVoice) { this.state.set('error'); this.failure.set({ itemId: item.id, reason: 'voice' }); }
    return Promise.resolve(!this.noVoice);
  }
  playDirections(n: number) {
    this.played.push(`directions/${n}`);
    if (this.noVoice) { this.state.set('error'); this.failure.set({ itemId: 'directions', reason: 'voice' }); }
    return Promise.resolve(!this.noVoice);
  }
  prefetch() {}
  stop() {}
}

/** Annonces d'examen (mêmes numéros que l'API) : parlées au Listening, imprimées au Reading. */
const DIRECTIONS: Direction[] = [
  { number: 0, spoken: true, text: 'Listening section.' },
  { number: 2, spoken: true, text: 'Part two.' },
  { number: 5, spoken: false, text: 'Part five.' },
  { number: 8, spoken: true, text: 'End of the Listening section.' },
  { number: 9, spoken: false, text: 'Reading section: {minutes} minutes.' },
  { number: 10, spoken: false, text: 'Reading section.' },
];

describe('ToeicItemComponent', () => {
  let fixture: ComponentFixture<ToeicItemComponent>;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    new I18n().set('fr');
    TestBed.configureTestingModule({ imports: [ToeicItemComponent], providers: [{ provide: ToeicAudio, useClass: FakeAudio }] });
    fixture = TestBed.createComponent(ToeicItemComponent);
  });
  afterEach(() => new I18n().set('en'));

  it("en Part 2, ne montre que les lettres tant que la question n'est pas corrigée", () => {
    fixture.componentRef.setInput('item', part2);
    fixture.componentRef.setInput('reveal', 'answered');
    fixture.detectChanges();
    const options = [...el().querySelectorAll('.tx-option')];
    expect(options.length).toBe(3);
    expect(el().querySelector('.tx-options')!.classList).toContain('letters-only');
    expect(el().textContent).not.toContain('meeting room');
    expect(el().querySelector('.tx-transcript')).toBeNull();
  });

  it('après la réponse : bonne réponse, pourquoi chaque autre option est fausse, conseil et transcription', () => {
    const answer: AnswerView = {
      itemId: 'p2-01', question: 0, choice: 1, flagged: false, seconds: 4, correct: false, reveal: reveal(0),
      transcript: [{ voice: 'gb-m', text: 'Where is the training session?' }, { voice: 'us-w', text: 'A. In the meeting room.' }],
    };
    fixture.componentRef.setInput('item', part2);
    fixture.componentRef.setInput('reveal', 'answered');
    fixture.componentRef.setInput('answers', { [answerKey('p2-01', 0)]: answer });
    fixture.detectChanges();
    const options = [...el().querySelectorAll('.tx-option')];
    expect(options[0].classList).toContain('correct');
    expect(options[1].classList).toContain('wrong');
    expect(options[1].textContent).toContain('Yes, I met him.');
    expect(options[1].textContent).toContain('Répond oui/non');
    expect(options[2].textContent).toContain('Donne une heure');
    expect(options[0].querySelector('.tx-why')).toBeNull();
    expect(el().querySelector('.tx-feedback')!.textContent).toContain('la réponse est A');
    expect(el().querySelector('.tx-tip')!.textContent).toContain('Écoute le premier mot');
    expect(el().querySelector('.tx-transcript')!.textContent).toContain('Where is the training session?');
    expect(el().querySelector('.tx-transcript')!.textContent).toContain('UK');
    expect((options[2] as HTMLButtonElement).disabled).toBeTrue(); // corrigée : on ne change plus
  });

  it("en évaluation, ne corrige rien et laisse marquer la question", () => {
    const chosen: AnswerView[] = [];
    fixture.componentRef.setInput('item', part5);
    fixture.componentRef.setInput('reveal', 'none');
    fixture.componentRef.setInput('flaggable', true);
    fixture.componentRef.setInput('answers', { [answerKey('p5-01', 0)]: { itemId: 'p5-01', question: 0, choice: 2, flagged: false, seconds: 9 } });
    fixture.componentInstance.choose.subscribe(e => chosen.push({ itemId: '', question: e.question, choice: e.choice, flagged: false, seconds: 0 }));
    let flagged = false;
    fixture.componentInstance.flag.subscribe(e => (flagged = e.flagged));
    fixture.detectChanges();
    expect(el().querySelector('.tx-feedback')).toBeNull();
    expect(el().querySelector('.tx-blank')!.textContent).toContain('locate'); // le choix remplit le blanc
    expect(el().querySelector('.tx-gen')).not.toBeNull(); // question générée : toujours signalée
    (el().querySelectorAll('.tx-option')[0] as HTMLButtonElement).click();
    expect(chosen[0].choice).toBe(0);
    (el().querySelector('.tx-flag') as HTMLButtonElement).click();
    expect(flagged).toBeTrue();
  });
});

describe('ToeicSessionPage', () => {
  let fixture: ComponentFixture<ToeicSessionPage>;
  let api: jasmine.SpyObj<ToeicService>;
  let router: Router;
  let audio: FakeAudio;

  const attempt = (over: Partial<AttemptView>): AttemptView => ({
    id: 'att-1', kind: 'practice', ref: 'part:5', feedback: true, timed: false, phase: 'reading', readingSeconds: null, readingRemaining: null,
    questions: 1, items: [part5], answers: [], submitted: false, ...over,
  });

  const setup = (a: AttemptView) => {
    api = jasmine.createSpyObj<ToeicService>('ToeicService', ['attempt', 'answer', 'startReading', 'submit', 'directions']);
    api.attempt.and.resolveTo(a);
    api.directions.and.resolveTo([]);
    audio = new FakeAudio();
    TestBed.configureTestingModule({
      imports: [ToeicSessionPage],
      providers: [
        provideRouter([]),
        { provide: ToeicService, useValue: api },
        { provide: ToeicAudio, useValue: audio },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'att-1' }), queryParamMap: convertToParamMap({}) } } },
      ],
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(ToeicSessionPage);
  };
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => localStorage.removeItem('toeic.heard.att-1'));

  it('en entraînement, corrige aussitôt et propose de voir le bilan', fakeAsync(() => {
    setup(attempt({}));
    api.answer.and.resolveTo({
      itemId: 'p5-01', question: 0, choice: 1, flagged: false, seconds: 5, correct: false,
      reveal: { index: 0, answer: 0, options: part5.questions[0].options!, explanation: 'Il faut un verbe conjugué.', why: [null, 'Forme en -ing.', 'Base verbale.', 'Nom.'], skill: 'verb', tip: null },
    });
    api.submit.and.resolveTo({} as never);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('app-toeic-mode')!.getAttribute('data-mode')).toBe('practice');

    (el().querySelectorAll('.tx-option')[1] as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    expect(api.answer).toHaveBeenCalledWith('att-1', jasmine.objectContaining({ itemId: 'p5-01', question: 0, choice: 1, flagged: false }));
    expect(el().querySelector('.tx-feedback')!.textContent).toContain('Il faut un verbe conjugué.');

    const finish = [...el().querySelectorAll('.tx-steps button')].at(-1) as HTMLButtonElement;
    finish.click(); // tout est répondu : remise directe
    flushMicrotasks();
    expect(api.submit).toHaveBeenCalledWith('att-1');
    expect(router.navigate).toHaveBeenCalledWith(['/toeic/resultat', 'att-1'], { queryParams: undefined });
  }));

  it("en examen, le chrono du Reading remet la copie à zéro, sans correction pendant l'épreuve", fakeAsync(() => {
    setup(attempt({ kind: 'mock', ref: 'mock-1', feedback: false, timed: true, readingSeconds: 4500, readingRemaining: 3 }));
    api.answer.and.resolveTo({ itemId: 'p5-01', question: 0, choice: 2, flagged: false, seconds: 1 });
    api.submit.and.resolveTo({} as never);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-timer')!.textContent).toContain('0:03');
    expect(el().querySelector('.tx-palette')).not.toBeNull();

    (el().querySelectorAll('.tx-option')[2] as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-feedback')).toBeNull();

    tick(3000);
    flushMicrotasks();
    expect(api.submit).toHaveBeenCalledWith('att-1');
    expect(router.navigate).toHaveBeenCalledWith(['/toeic/resultat', 'att-1'], { queryParams: { temps: 'fini' } });
    fixture.destroy();
  }));

  it("annonce le temps restant une seule fois, au passage de la dernière minute", fakeAsync(() => {
    setup(attempt({ kind: 'mini', feedback: false, timed: true, readingSeconds: 600, readingRemaining: 62 }));
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    const live = () => el().querySelector('[aria-live=polite]')!.textContent!.trim();
    expect(live()).toBe('');
    tick(2000);
    fixture.detectChanges();
    expect(live()).toBe('Time left: 1:00');
    tick(5000);
    fixture.detectChanges();
    expect(live()).toBe('Time left: 1:00'); // pas répété chaque seconde
    fixture.destroy();
  }));

  it("demande confirmation avant de remettre un examen incomplet", fakeAsync(() => {
    setup(attempt({ kind: 'mini', feedback: false, timed: true, readingSeconds: 600, readingRemaining: 600 }));
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    (el().querySelector('.tx-palette .primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    tick();
    const dialog = el().querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('1');
    expect(api.submit).not.toHaveBeenCalled();
    fixture.destroy();
  }));

  it("en écoute cadencée, joue chaque ensemble une fois puis passe au suivant", fakeAsync(() => {
    const p2b = { ...part2, id: 'p2-02' };
    setup(attempt({ kind: 'placement', feedback: false, timed: false, phase: 'listening', items: [part2, p2b, part5], questions: 3 }));
    api.startReading.and.resolveTo(attempt({ kind: 'placement', feedback: false, phase: 'reading', items: [part2, p2b, part5], questions: 3 }));
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-intro')).not.toBeNull();

    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    expect(audio.played).toEqual(['p2-01']);
    expect(el().querySelector('.tx-countdown')!.textContent).toContain('6');
    expect(localStorage.getItem('toeic.heard.att-1')).toBe('0');

    tick(6000); // délai de réponse écoulé : ensemble suivant, joué une seule fois
    flushMicrotasks();
    fixture.detectChanges();
    expect(audio.played).toEqual(['p2-01', 'p2-02']);

    tick(6000);
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-intro h1')!.textContent).toBeTruthy(); // fin de l'écoute
    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    expect(api.startReading).toHaveBeenCalledWith('att-1');
    expect(el().querySelector('.tx-sentence')).not.toBeNull();
    fixture.destroy();
  }));

  it("sans aucune voix pour lire, ne reste pas bloquée : message clair, réessayer ou passer", fakeAsync(() => {
    const p2b = { ...part2, id: 'p2-02' };
    setup(attempt({ kind: 'placement', feedback: false, timed: false, phase: 'listening', items: [part2, p2b, part5], questions: 3 }));
    audio.noVoice = true;
    TestBed.inject(I18n).set('fr');
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    const status = el().querySelector('.tx-listen-status')!;
    expect(status.getAttribute('data-state')).toBe('error');
    expect(status.textContent).toContain('voix anglaise');
    const [retry, skip] = [...status.querySelectorAll('button')] as HTMLButtonElement[];
    retry.click();
    flushMicrotasks();
    expect(audio.played).toEqual(['p2-01', 'p2-01']);
    skip.click();
    flushMicrotasks();
    expect(audio.played).toEqual(['p2-01', 'p2-01', 'p2-02']);
    fixture.destroy();
    TestBed.inject(I18n).set('en');
  }));

  it("comme le jour J, annonce chaque partie du Listening avant ses enregistrements, puis imprime les consignes du Reading", fakeAsync(() => {
    const p2b = { ...part2, id: 'p2-02' };
    setup(attempt({ kind: 'placement', feedback: false, timed: false, phase: 'listening', items: [part2, p2b, part5], questions: 3 }));
    api.directions.and.resolveTo(DIRECTIONS);
    api.startReading.and.resolveTo(attempt({ kind: 'placement', feedback: false, phase: 'reading', items: [part2, p2b, part5], questions: 3 }));
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-intro')!.textContent).toContain('recorded announcement');

    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    // Seule la Part 2 est au programme du Listening : pas d'annonce d'ouverture (elle décrit les quatre parties).
    expect(audio.played).toEqual(['directions/2', 'p2-01']);

    tick(6000);
    flushMicrotasks();
    fixture.detectChanges();
    expect(audio.played).toEqual(['directions/2', 'p2-01', 'p2-02']); // même partie : pas de nouvelle annonce

    tick(6000);
    flushMicrotasks();
    fixture.detectChanges();
    expect(audio.played.at(-1)).toBe('directions/8'); // fin du Listening annoncée, puis la pause
    expect(el().querySelector('.tx-intro h1')).not.toBeNull();

    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    const printed = [...el().querySelectorAll('.tx-directions-print')].map(e => e.textContent ?? '');
    expect(printed.length).toBe(2);
    expect(printed[0]).toContain('Reading section.');
    expect(printed[1]).toContain('Part five.');
    fixture.destroy();
  }));

  it("sans voix, l'annonce reste affichée jusqu'au clic : les enregistrements attendent", fakeAsync(() => {
    setup(attempt({ kind: 'mock', ref: 'mock-1', feedback: false, timed: true, readingSeconds: 4500, phase: 'listening', items: [part2, part5], questions: 2 }));
    api.directions.and.resolveTo(DIRECTIONS);
    audio.noVoice = true;
    TestBed.inject(I18n).set('fr');
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    (el().querySelector('.tx-intro .primary') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();

    const card = el().querySelector('.tx-directions')!;
    expect(card.querySelector('h1')!.textContent).toContain('Part 2 · Questions-réponses');
    expect(card.textContent).toContain('Part two.');
    expect(card.textContent).toContain('voix anglaise');
    expect(audio.played).toEqual(['directions/2']);

    (card.querySelector('button') as HTMLButtonElement).click();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-directions')).toBeNull();
    expect(audio.played).toEqual(['directions/2', 'p2-01']);
    fixture.destroy();
    TestBed.inject(I18n).set('en');
  }));

  it("au Reading d'un examen blanc, la consigne de la section donne la durée", fakeAsync(() => {
    setup(attempt({ kind: 'mock', ref: 'mock-1', feedback: false, timed: true, readingSeconds: 4500, readingRemaining: 4500, items: [part2, part5], questions: 2 }));
    api.directions.and.resolveTo(DIRECTIONS);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(el().querySelector('.tx-directions-print')!.textContent).toContain('Reading section: 75 minutes.');
    fixture.destroy();
  }));

  it("un test ciblé sur une partie du Reading n'imprime que la consigne de cette partie", fakeAsync(() => {
    setup(attempt({ kind: 'mini', ref: 'parts:5', feedback: false, timed: true, readingSeconds: 300, readingRemaining: 300, items: [part5], questions: 1 }));
    api.directions.and.resolveTo(DIRECTIONS);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    const printed = [...el().querySelectorAll('.tx-directions-print')].map(e => e.textContent ?? '');
    expect(printed.length).toBe(1);
    expect(printed[0]).toContain('Part five.');
    expect(printed[0]).not.toContain('Reading section');
    fixture.destroy();
  }));
});
