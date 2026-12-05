import { HttpErrorResponse } from '@angular/common/http';
import { I18n } from './i18n';
import { answerError, tokenize } from './games';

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
