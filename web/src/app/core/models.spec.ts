import { apiError } from './models';

describe('apiError', () => {
  it('reprend le message renvoyé par l’API', () => {
    expect(apiError({ error: { message: 'Email ou mot de passe incorrect.' } })).toBe('Email ou mot de passe incorrect.');
  });

  it('reprend la première erreur de validation', () => {
    const err = { error: { errors: { Password: ['Le mot de passe est trop court.'], Email: ['Email invalide.'] } } };
    expect(apiError(err)).toBe('Le mot de passe est trop court.');
  });

  it('utilise le message par défaut sinon', () => {
    expect(apiError(new Error('réseau'))).toBe('Une erreur est survenue.');
    expect(apiError(null, 'Impossible de charger.')).toBe('Impossible de charger.');
  });
});
