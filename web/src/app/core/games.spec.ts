import { HttpErrorResponse } from '@angular/common/http';
import { I18n } from './i18n';
import { GAMES, answerError, forbiddenUsed, gameText, highlight, tokenize } from './games';
import { EN } from './i18n/en';
import { FR } from './i18n/fr';
import { AR } from './i18n/ar';

describe('Détective des fautes : découpage du texte', () => {
  it('marque les mots des fautes, en mots entiers seulement', () => {
    const tokens = tokenize('I go to the go-kart and buyed two apple.', [
      { wrong: 'buyed', right: 'bought', explanation: '' },
      { wrong: 'two apple', right: 'two apples', explanation: '' },
    ]);
    const marked = tokens.filter(t => t.error !== null).map(t => `${t.text}:${t.error}`);
    expect(marked).toEqual(['buyed:0', 'two:1', 'apple:1']);
    expect(tokens.find(t => t.text === 'go')!.error).toBeNull();
    expect(tokens.map(t => t.text).join('')).toBe('I go to the go-kart and buyed two apple.');
  });
});

describe('answerError', () => {
  const i18n = new I18n();
  // La langue choisie est gardée dans localStorage : on la remet en anglais pour ne pas changer les autres tests.
  afterEach(() => i18n.set('en'));
  const refused = (code: string, foreign: string[] = []) =>
    new HttpErrorResponse({ status: 422, error: { message: 'serveur', code, foreign } });

  it('nomme la langue attendue quand la réponse est dans une autre langue', () => {
    i18n.set('fr');
    expect(answerError(refused('wrong_language'), i18n, 'en')).toBe("Réponds dans la langue que tu apprends (Anglais). Cette réponse n'a pas été comptée.");
  });

  it('montre les mots à remplacer quand la réponse mélange deux langues', () => {
    i18n.set('en');
    expect(answerError(refused('mixed_language', ['gato']), i18n, 'en')).toContain('« gato »');
    expect(answerError(refused('mixed_language'), i18n, 'fr')).toContain('French');
  });

  it('garde le message du serveur pour les autres erreurs', () => {
    expect(answerError(new HttpErrorResponse({ status: 402, error: { message: 'Plus de crédits' } }), i18n, 'en')).toBe('Plus de crédits');
  });
});

describe('Fais-moi deviner : mots interdits repérés pendant la frappe', () => {
  const banned = ['umbrella', 'rain', 'open up'];
  it('repère le mot, ses formes proches et les expressions', () => {
    expect(forbiddenUsed('You use it when it rains', banned)).toBe('rain');
    expect(forbiddenUsed('Two Umbrellas!', banned)).toBe('umbrella');
    expect(forbiddenUsed('you open up the thing', banned)).toBe('open up');
  });
  it('ne confond pas un mot qui contient un mot interdit court', () => {
    expect(forbiddenUsed('It keeps you dry outside', banned)).toBeNull();
    expect(forbiddenUsed('I open the door', banned)).toBeNull();
    expect(forbiddenUsed('a train or a brain', ['rai'])).toBeNull();
  });
});

describe('Messagerie : passages qui donnent les réponses', () => {
  it('surligne les preuves sans changer le texte', () => {
    const text = 'The party is on Saturday at eight. Bring some bread!';
    const parts = highlight(text, ['on saturday', 'bring some bread', '', 'absent']);
    expect(parts.filter(p => p.mark).map(p => p.text)).toEqual(['on Saturday', 'Bring some bread']);
    expect(parts.map(p => p.text).join('')).toBe(text);
  });
  it('fusionne des passages qui se chevauchent', () => {
    const parts = highlight('at eight tonight', ['at eight', 'eight tonight']);
    expect(parts.map(p => p.text).join('')).toBe('at eight tonight');
    expect(parts.filter(p => p.mark).map(p => p.text).join('')).toBe('at eight tonight');
  });
});

describe('Fiches des jeux', () => {
  it('chaque jeu a un nom, un principe, une consigne, un objectif et 3 étapes dans les 3 langues', () => {
    for (const g of GAMES) {
      for (const part of ['title', 'tagline', 'do', 'goal', 'step1', 'step2', 'step3'] as const) {
        const key = gameText(g.id, part);
        for (const dict of [EN, FR, AR] as Record<string, string>[]) expect(dict[key]).withContext(key).toBeTruthy();
      }
      for (const s of g.skills) expect((EN as Record<string, string>)[s]).withContext(s).toBeTruthy();
    }
    expect(GAMES.map(g => g.id)).not.toContain('words' as never);
  });
});
