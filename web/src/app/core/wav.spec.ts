import { toWav16kMono } from './wav';

/** Fabrique un WAV PCM 16 bits (sinusoïde) pour simuler un enregistrement du navigateur. */
function makeWav(sampleRate: number, channels: number, seconds: number): Blob {
  const frames = Math.round(sampleRate * seconds);
  const view = new DataView(new ArrayBuffer(44 + frames * channels * 2));
  const ascii = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  ascii(0, 'RIFF'); view.setUint32(4, 36 + frames * channels * 2, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, frames * channels * 2, true);
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < channels; c++)
      view.setInt16(44 + (i * channels + c) * 2, Math.sin(i / 10) * 12000, true);
  return new Blob([view], { type: 'audio/wav' });
}

describe('toWav16kMono', () => {
  it('convertit un enregistrement stéréo 44,1 kHz en WAV 16 kHz mono', async () => {
    const wav = await toWav16kMono(makeWav(44100, 2, 0.5));
    const view = new DataView(await wav.arrayBuffer());
    const text = (o: number, n: number) => String.fromCharCode(...new Uint8Array(view.buffer, o, n));

    expect(wav.type).toBe('audio/wav');
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);          // mono
    expect(view.getUint32(24, true)).toBe(16000);      // 16 kHz
    expect(view.getUint16(34, true)).toBe(16);         // 16 bits
    expect(view.getUint32(40, true)).toBe(8000 * 2);   // 0,5 s × 16 000 échantillons × 2 octets
    expect(view.getInt16(44 + 400, true)).not.toBe(0); // le son est bien là
  });
});
