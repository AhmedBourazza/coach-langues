import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionSummary } from '../core/models';
import { SessionSummaryComponent } from './session-summary.component';

const summary = (score: number | null): SessionSummary => ({
  sessionId: '1',
  scenarioTitle: 'Commander au restaurant',
  scenarioSlug: 'restaurant',
  stats: { learnerMessages: 3, messagesWithoutError: 2, corrections: 1, newWords: 2, durationMinutes: 4 },
  feedback: score === null ? null : {
    score, headline: 'Belle scène.', strengths: ['Clair'], advice: 'Rejoue-la.',
    recurringErrors: [{ pattern: 'Want + to', example: 'I want eat → I want to eat', tip: 'Want to + verbe.' }],
  },
  words: [{ term: 'menu', translation: 'carte', example: null }],
});

describe('SessionSummaryComponent', () => {
  let fixture: ComponentFixture<SessionSummaryComponent>;

  const render = (s: SessionSummary) => {
    fixture.componentRef.setInput('summary', s);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SessionSummaryComponent], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(SessionSummaryComponent);
  });

  it('colore le tampon selon le score', () => {
    expect(render(summary(82)).querySelector('.stamp')!.className).toContain('good');
    expect(render(summary(60)).querySelector('.stamp')!.className).toContain('mid');
    expect(render(summary(30)).querySelector('.stamp')!.className).toContain('low');
  });

  it('affiche la critique, les erreurs à retravailler et les mots notés', () => {
    const el = render(summary(82));
    expect(el.textContent).toContain('Belle scène.');
    expect(el.textContent).toContain('I want eat → I want to eat');
    expect(el.querySelector('a[href="/vocabulaire"]')).not.toBeNull();
  });

  it('affiche l’arabe de droite à gauche, même avec un mot latin au milieu', () => {
    const s = summary(80);
    s.feedback!.recurringErrors[0].tip = 'في المقابلات الرسمية تجنب الاختصارات مثل info.';
    s.words = [{ term: 'entretien', translation: 'مقابلة عمل', example: null }];
    const el = render(s);

    const tip = [...el.querySelectorAll('.error-pattern p')].find(p => p.textContent!.includes('info')) as HTMLElement;
    expect(tip.getAttribute('dir')).toBe('auto');
    expect(getComputedStyle(tip).direction).toBe('rtl');
    expect(el.querySelector('.review-words bdi')!.textContent).toBe('مقابلة عمل');
  });

  it('n’affiche pas de tampon sans réplique', () => {
    const el = render(summary(null));
    expect(el.querySelector('.stamp')).toBeNull();
    expect(el.textContent).toContain('No lines, no review.');
  });

  it('propose une nouvelle scène', () => {
    render(summary(82));
    let restarted = false;
    fixture.componentInstance.restart.subscribe(() => (restarted = true));
    (fixture.nativeElement.querySelector('button.primary') as HTMLButtonElement).click();
    expect(restarted).toBeTrue();
  });
});
