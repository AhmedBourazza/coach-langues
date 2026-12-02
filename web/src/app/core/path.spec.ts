import { Exercise, correctAnswer, isCorrect } from './path';

describe('Correction des exercices', () => {
  const gap: Exercise = { type: 'gap', prompt: '', sentence: 'I ___ Ahmed.', answers: ['am', "'m"], explanation: '' };
  const choice: Exercise = { type: 'choice', prompt: '', options: ['am', 'is'], answerIndex: 0, explanation: '' };
  const order: Exercise = { type: 'order', prompt: '', answers: ["I'm from France"], words: ['France', 'from', "I'm"], explanation: '' };

  it('ignore la casse, la ponctuation et les espaces', () => {
    expect(isCorrect(gap, ' AM ')).toBeTrue();
    expect(isCorrect(order, "I’m from France.")).toBeTrue();
    expect(isCorrect(gap, 'is')).toBeFalse();
    expect(isCorrect(order, 'I am from France')).toBeTrue(); // forme complète acceptée
  });

  it('un QCM se corrige par l’index du choix', () => {
    expect(isCorrect(choice, '0')).toBeTrue();
    expect(isCorrect(choice, '1')).toBeFalse();
    expect(correctAnswer(choice)).toBe('am');
  });

  it('pas de réponse, pas de point', () => {
    expect(isCorrect(gap, null)).toBeFalse();
  });
});
