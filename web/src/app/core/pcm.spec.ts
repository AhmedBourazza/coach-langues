import { floatToPcm16, pcm16ToFloat, resample, rms } from './pcm';

describe('pcm', () => {
  it('convertit aller-retour Float32 ↔ PCM 16 bits sans perte notable', () => {
    const input = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const back = pcm16ToFloat(floatToPcm16(input));

    expect(back.length).toBe(5);
    input.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
  });

  it('écrête les valeurs hors de [-1, 1]', () => {
    const back = pcm16ToFloat(floatToPcm16(new Float32Array([2, -3])));
    expect(back[0]).toBeCloseTo(1, 3);
    expect(back[1]).toBeCloseTo(-1, 3);
  });

  it('rééchantillonne 48 kHz → 16 kHz (3 fois moins d’échantillons)', () => {
    const input = new Float32Array(4800).map((_, i) => Math.sin(i / 20));
    const out = resample(input, 48000, 16000);

    expect(out.length).toBe(1600);
    expect(out[100]).toBeCloseTo(input[300], 5);
  });

  it('mesure le volume', () => {
    expect(rms(new Float32Array(100))).toBe(0);
    expect(rms(new Float32Array(100).fill(0.5))).toBeCloseTo(0.5, 5);
  });
});
