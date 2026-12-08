import { TOEIC_AR, TOEIC_EN, TOEIC_FR } from '../core/i18n/toeic';
import { GUIDE_AR, GUIDE_EN, GUIDE_FR } from '../core/i18n/toeic-guide';
import {
  ABILITIES, AttemptView, ItemView, PARTS, QuestionClock, SKILLS, answerKey, blanks, chatLine, clock, firstReadingSet,
  focusLabel, lastHeard, levelOf, modeOf, partsLabel, resumeSet, slots, spaceOf, startLink, targetedParts, voiceInfo, weakest,
} from './toeic';

const item = (id: string, part: number, questions = 1): ItemView => ({
  id, part, difficulty: 2, topic: null, kind: null, photo: null, text: null, passages: null, graphic: null, segments: part <= 4 ? ['us-w'] : [],
  questions: Array.from({ length: questions }, (_, i) => ({ index: i, prompt: null, options: null, optionCount: part === 2 ? 3 : 4 })),
  generated: false,
});

const attempt = (items: ItemView[], answered: [string, number][], over: Partial<AttemptView> = {}): AttemptView => ({
  id: 'a', kind: 'mock', ref: 'mock-1', feedback: false, timed: true, phase: 'listening', readingSeconds: 4500, readingRemaining: null,
  questions: items.reduce((n, i) => n + i.questions.length, 0), items, submitted: false,
  answers: answered.map(([itemId, question]) => ({ itemId, question, choice: 0, flagged: false, seconds: 3 })),
  ...over,
});

describe('TOEIC : feuille de réponses', () => {
  const items = [item('p1', 1), item('p3', 3, 3), item('p5', 5), item('p7', 7, 2)];

  it('numérote les questions de 1 à N, ensemble par ensemble', () => {
    expect(slots({ items }).map(s => `${s.number}:${s.item.id}#${s.question.index}`))
      .toEqual(['1:p1#0', '2:p3#0', '3:p3#1', '4:p3#2', '5:p5#0', '6:p7#0', '7:p7#1']);
    expect(firstReadingSet(items)).toBe(2);
    expect(firstReadingSet([item('x', 2)])).toBe(1);
  });

  it("reprend l'écoute cadencée après le dernier ensemble entendu, jamais au-delà du Reading", () => {
    expect(resumeSet(attempt(items, []), -1)).toBe(0);
    expect(resumeSet(attempt(items, []), 0)).toBe(1); // entendu mais sans réponse : on ne réécoute pas
    expect(resumeSet(attempt(items, []), 5)).toBe(2);
  });

  it("sans trace sur l'appareil, ne rejoue pas un enregistrement auquel on a déjà répondu", () => {
    const a = attempt(items, [['p3', 1]]);
    expect(lastHeard(a, -1)).toBe(1); // stockage effacé : la réponse suffit
    expect(lastHeard(a, 0)).toBe(1);
    expect(lastHeard(attempt(items, []), 0)).toBe(0);
    expect(lastHeard(attempt(items, [['p5', 0]]), -1)).toBe(-1); // le Reading ne compte pas
    expect(resumeSet(a, lastHeard(a, -1))).toBe(2);
  });

  it('reprend le Reading au premier ensemble incomplet', () => {
    const a = attempt(items, [['p5', 0], ['p7', 0]], { phase: 'reading' });
    expect(resumeSet(a, 1)).toBe(3);
    expect(resumeSet(attempt(items, [['p5', 0], ['p7', 0], ['p7', 1]], { phase: 'reading' }), 1)).toBe(2);
  });

  it('reprend une séance formative à la première question sans réponse', () => {
    const a = attempt(items, [['p1', 0], ['p3', 0]], { feedback: true, kind: 'practice' });
    expect(resumeSet(a, -1)).toBe(1);
    const done = attempt(items, slots({ items }).map(s => [s.item.id, s.question.index] as [string, number]), { feedback: true });
    expect(resumeSet(done, -1)).toBe(3);
    expect(resumeSet({ ...done, phase: 'reading' }, -1)).toBe(3); // entraînement Reading terminé : dernière série
    expect(resumeSet({ ...a, phase: 'reading' }, -1)).toBe(1);
  });
});

describe('TOEIC : temps par question', () => {
  it("donne à chaque réponse le temps écoulé depuis la précédente, sans jamais baisser", () => {
    let now = 0;
    const c = new QuestionClock(() => now);
    c.start();
    now = 40_000;
    expect(c.record('s#0')).toBe(40);
    now = 55_000;
    expect(c.record('s#1')).toBe(15);
    now = 60_000;
    expect(c.record('s#0')).toBe(45); // changer d'avis ajoute du temps à la même question
    expect(c.record('s#2', 120)).toBe(120); // déjà enregistré plus haut par le serveur : on garde le maximum
  });

  it('affiche les minutes et les heures', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(65)).toBe('1:05');
    expect(clock(4500)).toBe('1:15:00');
    expect(clock(-3)).toBe('0:00');
  });
});

describe('TOEIC : textes', () => {
  it('repère le blanc de la Part 5 et les blancs numérotés de la Part 6', () => {
    expect(blanks('The printer ____ on the second floor.')).toEqual([
      { text: 'The printer ', blank: null }, { text: '', blank: 0 }, { text: ' on the second floor.', blank: null },
    ]);
    expect(blanks('We [1] the delay. Please [2] us.').filter(p => p.blank !== null).map(p => p.blank)).toEqual([1, 2]);
  });

  it('découpe une ligne de discussion « Nom (heure) : texte »', () => {
    expect(chatLine('Mia Torres (9:02): Hi Ben, are you there?')).toEqual({ who: 'Mia Torres', time: '9:02', text: 'Hi Ben, are you there?' });
    expect(chatLine('Ben: Yes.')).toEqual({ who: 'Ben', time: null, text: 'Yes.' });
    expect(chatLine('No speaker here')).toBeNull();
  });

  it("déduit l'accent et la voix du code", () => {
    expect(voiceInfo('gb-w2')).toEqual({ locale: 'en-GB', accent: 'gb', female: true });
    expect(voiceInfo('au-m')).toEqual({ locale: 'en-AU', accent: 'au', female: false });
    expect(voiceInfo('us-m2').locale).toBe('en-US');
  });
});

describe('TOEIC : recommandations', () => {
  it('propose les parties et notions les plus faibles, à partir de 2 réponses et sous 70 %', () => {
    const r = weakest({
      parts: [
        { part: 2, correct: 1, total: 5, unanswered: 0, averageSeconds: null, targetSeconds: 0 },
        { part: 5, correct: 6, total: 10, unanswered: 0, averageSeconds: 18, targetSeconds: 20 },
        { part: 7, correct: 9, total: 10, unanswered: 0, averageSeconds: 70, targetSeconds: 61 },
        { part: 1, correct: 0, total: 1, unanswered: 0, averageSeconds: null, targetSeconds: 0 },
      ],
      skills: [
        { skill: 'verb', domain: 'grammar', correct: 1, total: 4 },
        { skill: 'infer', domain: 'reading', correct: 1, total: 4 },
        { skill: 'detail', domain: 'listening', correct: 3, total: 3 },
      ],
    });
    expect(r.parts.map(p => p.part)).toEqual([2, 5]);
    expect(r.skills.map(s => s.skill)).toEqual(['verb', 'infer']);
  });

  it("ouvre la bonne page pour chaque étape du plan", () => {
    expect(startLink('lesson', 'l-p1')).toEqual({ path: ['/toeic/lecon', 'l-p1'] });
    expect(startLink('practice', 'skill:verb')).toEqual({ path: ['/toeic/pratiquer'], query: { ref: 'skill:verb' } });
    expect(startLink('review', null)).toEqual({ path: ['/toeic/pratiquer'], query: { ref: 'review' } });
    expect(startLink('mock', 'mock-1')).toEqual({ path: ['/toeic/se-tester'], query: { type: 'mock', mock: 'mock-1' } });
    expect(startLink('mini', null)).toEqual({ path: ['/toeic/se-tester'], query: { type: 'mini' } });
    expect(startLink('placement', null).path).toEqual(['/toeic/diagnostic']);
    expect(modeOf('mock')).toBe('mock');
    expect(modeOf('check')).toBe('assess');
    expect(modeOf('lesson')).toBe('learn');
  });
});

describe('TOEIC : traductions', () => {
  it('a les mêmes clés en anglais, en français et en arabe, sans texte vide', () => {
    const en = Object.keys(TOEIC_EN).sort();
    expect(Object.keys(TOEIC_FR).sort()).toEqual(en);
    expect(Object.keys(TOEIC_AR).sort()).toEqual(en);
    for (const dict of [TOEIC_EN, TOEIC_FR, TOEIC_AR] as Record<string, string>[])
      for (const [k, v] of Object.entries(dict)) expect(v.trim()).withContext(k).not.toBe('');
  });

  it('traduit chaque partie, notion, capacité et type de séance venant du serveur', () => {
    const keys = new Set(Object.keys(TOEIC_EN));
    const needed = [
      ...PARTS.map(p => `toeic.part.${p.part}`),
      ...SKILLS.map(s => `toeic.skill.${s.code}`),
      ...ABILITIES.map(a => `toeic.ability.${a}`),
      ...['placement', 'lesson', 'check', 'practice', 'review', 'mini', 'mock'].map(k => `toeic.kind.${k}`),
      ...['listening', 'reading', 'grammar', 'vocabulary'].map(d => `toeic.domain.${d}`),
      ...['placement', 'reviews', 'lesson', 'weak-skill', 'weak-part', 'mini', 'mock'].map(r => `toeic.reason.${r}`),
      ...['new', 'started', 'mastered'].map(s => `toeic.status.${s}`),
      ...['learn', 'practice', 'review', 'assess', 'mock', 'stats'].map(m => `toeic.mode.${m}`),
      ...['email', 'advertisement', 'article', 'form', 'notice', 'text-message', 'schedule', 'webpage', 'chat', 'memo', 'invoice',
        'announcement', 'letter', 'table', 'review'].map(d => `toeic.doc.${d}`),
    ];
    expect(needed.filter(k => !keys.has(k))).toEqual([]);
  });

  it('garde les paramètres de chaque texte dans les trois langues', () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const [k, v] of Object.entries(TOEIC_EN)) {
      expect(params((TOEIC_FR as Record<string, string>)[k])).withContext(`fr ${k}`).toBe(params(v));
      expect(params((TOEIC_AR as Record<string, string>)[k])).withContext(`ar ${k}`).toBe(params(v));
    }
  });
});

describe('TOEIC : page « L\'examen »', () => {
  it('a les mêmes textes en anglais, en français et en arabe, avec les mêmes paramètres', () => {
    const en = Object.keys(GUIDE_EN).sort();
    expect(Object.keys(GUIDE_FR).sort()).toEqual(en);
    expect(Object.keys(GUIDE_AR).sort()).toEqual(en);
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const [k, v] of Object.entries(GUIDE_EN)) {
      for (const dict of [GUIDE_FR, GUIDE_AR] as Record<string, string>[]) {
        expect(dict[k].trim()).withContext(k).not.toBe('');
        expect(params(dict[k])).withContext(k).toBe(params(v));
      }
    }
  });

  it('décrit chacune des 7 parties et répond à chaque question fréquente', () => {
    const keys = new Set(Object.keys(GUIDE_EN));
    const needed = PARTS.flatMap(p => ['see', 'do', 'tip'].map(f => `guide.part.${p.part}.${f}`));
    for (let n = 1; n <= 12; n++) needed.push(`guide.faq.${n}.q`, `guide.faq.${n}.a`);
    expect(needed.filter(k => !keys.has(k))).toEqual([]);
  });
});

describe('TOEIC : niveaux du CECRL', () => {
  it('situe un score sur les repères minimaux d\'ETS, sans niveau sous A1', () => {
    expect(levelOf(100)).toBeNull();
    expect(levelOf(120)).toBe('A1');
    expect(levelOf(550)).toBe('B1');
    expect(levelOf(784)).toBe('B1');
    expect(levelOf(785)).toBe('B2');
    expect(levelOf(990)).toBe('C1');
  });
});

describe('TOEIC : ce sur quoi porte une séance', () => {
  const i18n = { t: (key: string) => `«${key}»` };

  it('nomme la partie ou la notion travaillée, sans répéter le mode', () => {
    expect(focusLabel(i18n, 'practice', 'part:5', [5, 5, 5])).toBe('Part 5 · «toeic.part.5»');
    expect(focusLabel(i18n, 'practice', null, [3, 3])).toBe('Part 3 · «toeic.part.3»'); // partie la plus faible, choisie par le serveur
    expect(focusLabel(i18n, 'practice', 'skill:verb', [5, 6])).toBe('«toeic.skill.verb»');
    expect(focusLabel(i18n, 'practice', null, [2, 5])).toBeNull();
    expect(focusLabel(i18n, 'review', null, [1, 7])).toBeNull(); // « Révision · Révision » : rien à ajouter
    expect(focusLabel(i18n, 'mock', 'mock-1', [1, 7])).toBeNull();
    expect(focusLabel(i18n, 'placement', null, [1, 7])).toBe('«toeic.kind.placement»');
    expect(focusLabel(i18n, 'mini', 'parts:2,5', [2, 5])).toBe('«toeic.kind.targeted» · Parts 2, 5');
    expect(focusLabel(i18n, 'mini', null, [1, 7])).toBe('«toeic.kind.mini»');
  });

  it("range chaque séance dans son espace et lit les parties d'un test ciblé", () => {
    expect(spaceOf('lesson')).toBe('learn');
    expect(spaceOf('check')).toBe('learn');
    expect(spaceOf('review')).toBe('practice');
    expect(spaceOf('placement')).toBe('profile');
    expect(spaceOf('mini')).toBe('test');
    expect(targetedParts('parts:1,7')).toEqual([1, 7]);
    expect(targetedParts('parts:9')).toBeNull();
    expect(targetedParts('part:1')).toBeNull();
    expect(targetedParts(null)).toBeNull();
    expect(partsLabel([5])).toBe('Part 5');
  });
});

describe('TOEIC : clés de réponse', () => {
  it('distinguent les questions d’un même ensemble', () => {
    expect(answerKey('p3-01', 0)).not.toBe(answerKey('p3-01', 1));
  });
});
