import { Correction } from './models';

/** Morceau de phrase : inchangé, ou différent entre ce que l'apprenant a dit et la version corrigée. */
export interface Segment { text: string; changed: boolean }

/**
 * Applique les corrections à une copie de la phrase (même règle que le serveur : première occurrence, casse ignorée).
 * La phrase d'origine n'est jamais modifiée.
 */
export function applyCorrections(text: string, corrections: readonly Correction[]): string {
  let result = text;
  for (const c of corrections) {
    if (!c.original || !c.corrected) continue;
    const i = result.toLocaleLowerCase().indexOf(c.original.toLocaleLowerCase());
    if (i >= 0) result = result.slice(0, i) + c.corrected + result.slice(i + c.original.length);
  }
  return result.normalize('NFC');
}

const TOKEN = /\s+|[\p{L}\p{M}\p{N}'’-]+|[^\s\p{L}\p{M}\p{N}'’-]+/gu;
const key = (t: string) => t.toLocaleLowerCase().replace(/’/g, "'");

/**
 * Compare la phrase d'origine et la phrase corrigée mot à mot (plus longue sous-suite commune) :
 * côté original, les mots retirés ou remplacés ; côté corrigé, les mots ajoutés ou remplaçants.
 */
export function diffSides(original: string, corrected: string): { original: Segment[]; corrected: Segment[] } {
  // NFC : « e » + accent combinant devient « è », sinon l'accent serait comparé et affiché à part.
  const a = original.normalize('NFC').match(TOKEN) ?? [];
  const b = corrected.normalize('NFC').match(TOKEN) ?? [];
  const wa = a.map((_, i) => i).filter(i => !/^\s+$/.test(a[i]));
  const wb = b.map((_, i) => i).filter(i => !/^\s+$/.test(b[i]));
  const n = wa.length, m = wb.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = key(a[wa[i]]) === key(b[wb[j]]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const keepA = new Set<number>(), keepB = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m;) {
    if (key(a[wa[i]]) === key(b[wb[j]])) { keepA.add(wa[i]); keepB.add(wb[j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return { original: segments(a, keepA), corrected: segments(b, keepB) };
}

/** Regroupe les morceaux voisins ; une espace entre deux mots changés fait partie du même passage surligné. */
function segments(tokens: string[], kept: Set<number>): Segment[] {
  const changed = tokens.map((t, i) => !/^\s+$/.test(t) && !kept.has(i));
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\s+$/.test(tokens[i])) continue;
    let p = i - 1, q = i + 1;
    while (p >= 0 && /^\s+$/.test(tokens[p])) p--;
    while (q < tokens.length && /^\s+$/.test(tokens[q])) q++;
    changed[i] = p >= 0 && q < tokens.length && changed[p] && changed[q];
  }
  const out: Segment[] = [];
  tokens.forEach((text, i) => {
    const last = out.at(-1);
    if (last && last.changed === changed[i]) last.text += text;
    else out.push({ text, changed: changed[i] });
  });
  return out;
}

/** Même phrase, à la casse, aux espaces et à l'apostrophe près. */
export function sameText(a: string, b: string): boolean {
  return key(a).replace(/\s+/g, ' ').trim() === key(b).replace(/\s+/g, ' ').trim();
}
