import { applyCorrections, diffSides, sameText } from './correction';
import { Correction } from './models';

const fix = (original: string, corrected: string, kind: Correction['kind'] = 'error'): Correction =>
  ({ original, corrected, explanation: '', kind });

const marked = (segments: { text: string; changed: boolean }[]) => segments.filter(s => s.changed).map(s => s.text);

describe('correction', () => {
  it('applique les corrections sur une copie sans toucher à la phrase d’origine', () => {
    const original = "J'ai être choqué.";
    const corrected = applyCorrections(original, [fix("J'ai être", "J'ai été")]);
    expect(corrected).toBe("J'ai été choqué.");
    expect(original).toBe("J'ai être choqué.");
  });

  it('une phrase dite dans une autre langue devient sa version dans la langue apprise, ou reste telle quelle sans version', () => {
    const said = 'Je me sens très fatigué.';
    expect(applyCorrections(said, [{ ...fix(said, 'I feel very tired.'), category: 'language' }])).toBe('I feel very tired.');
    expect(applyCorrections(said, [{ ...fix(said, ''), category: 'language' }])).toBe(said);
  });

  it('une phrase sans faute reste identique', () => {
    expect(applyCorrections('I looked around.', [])).toBe('I looked around.');
    const d = diffSides('I looked around.', 'I looked around.');
    expect(marked(d.original)).toEqual([]);
    expect(marked(d.corrected)).toEqual([]);
  });

  it('surligne ce qui est remplacé d’un côté et ce qui le remplace de l’autre', () => {
    const d = diffSides("J'ai être choqué.", "J'ai été choqué.");
    expect(marked(d.original)).toEqual(['être']);
    expect(marked(d.corrected)).toEqual(['été']);
    // Le texte d'origine est reconstitué à l'identique, espaces et ponctuation compris.
    expect(d.original.map(s => s.text).join('')).toBe("J'ai être choqué.");
  });

  it('plusieurs fautes dans la même phrase', () => {
    const original = "J'étais sûr que c'est le chien qui l'a laissé.";
    const corrected = applyCorrections(original, [fix("c'est", "c'était"), fix('a laissé', 'avait laissée')]);
    expect(corrected).toBe("J'étais sûr que c'était le chien qui l'avait laissée.");
    const d = diffSides(original, corrected);
    expect(marked(d.original)).toEqual(["c'est", "l'a laissé"]);
    expect(marked(d.corrected)).toEqual(["c'était", "l'avait laissée"]);
  });

  it('une correction qui ajoute un mot et en change l’ordre', () => {
    const d = diffSides('It fly?', 'Does it fly?');
    expect(marked(d.original)).toEqual([]);
    expect(marked(d.corrected)).toEqual(['Does']);
  });

  it('une transcription vocale sans ponctuation est comparée mot à mot', () => {
    const d = diffSides('i want eat a pizza', 'i want to eat a pizza');
    expect(marked(d.corrected)).toEqual(['to']);
    expect(d.original.map(s => s.text).join('')).toBe('i want eat a pizza');
  });

  it('casse et apostrophes ne comptent pas comme une différence', () => {
    expect(sameText("Je m’appelle Léa", "je m'appelle  léa")).toBeTrue();
    expect(marked(diffSides("L’hôtel est loin", "l'hôtel est loin").original)).toEqual([]);
  });

  it('un accent arrivé séparé de sa lettre reste dans le mot (pas de « tr◌̀s »)', () => {
    const d = diffSides("c'est un son tres dérangeant", "c'est un son tre\u0300s dérangeant");
    expect(marked(d.original)).toEqual(['tres']);
    expect(marked(d.corrected)).toEqual(['très']);
    expect(applyCorrections('tres', [fix('tres', 'tre\u0300s')])).toBe('très');
  });
});
