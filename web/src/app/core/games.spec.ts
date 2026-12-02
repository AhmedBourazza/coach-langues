import { tokenize } from './games';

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
