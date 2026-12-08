import { Injectable, computed, signal } from '@angular/core';
import { AR } from './i18n/ar';
import { CoreKey, EN, TextKey } from './i18n/en';
import { FR } from './i18n/fr';
import { setDefaultErrorText } from './models';

export type SiteLang = 'en' | 'fr' | 'ar';

export const SITE_LANGS: { code: SiteLang; label: string; short: string }[] = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'fr', label: 'Français', short: 'FR' },
  { code: 'ar', label: 'العربية', short: 'ع' },
];

const DICTS: Record<SiteLang, Record<CoreKey, string>> = { en: EN, fr: FR, ar: AR };

/** Textes des modules chargés à la demande (TOEIC) : ajoutés au chargement du module, hors du bundle initial. */
const EXTRA: Record<SiteLang, Record<string, string>> = { en: {}, fr: {}, ar: {} };
export function registerTexts(texts: Record<SiteLang, Record<string, string>>) {
  for (const lang of Object.keys(EXTRA) as SiteLang[]) Object.assign(EXTRA[lang], texts[lang]);
}

/**
 * Langue de l'interface d'un utilisateur connecté : sa langue principale (celle des explications), si le site est
 * traduit dans cette langue ; sinon l'anglais.
 */
export function siteLangFor(mainLanguage: string | null | undefined): SiteLang {
  return mainLanguage === 'fr' || mainLanguage === 'ar' || mainLanguage === 'en' ? mainLanguage : 'en';
}
const STORAGE_KEY = 'replique.lang';

/**
 * Langue de l'interface (anglais par défaut). L'arabe passe la page de droite à gauche.
 * Avant connexion : choisie dans l'en-tête. Après connexion : celle de la langue principale du profil (voir App).
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  readonly lang = signal<SiteLang>(readLang());
  readonly dir = computed(() => (this.lang() === 'ar' ? 'rtl' : 'ltr'));

  constructor() {
    setDefaultErrorText(() => this.t('common.error'));
    this.apply();
  }

  set(lang: SiteLang) {
    this.lang.set(lang);
    try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* stockage indisponible */ }
    this.apply();
  }

  /** Texte traduit ; {nom} est remplacé par params.nom. */
  t(key: TextKey, params?: Record<string, string | number>): string {
    const lang = this.lang();
    let text = (DICTS[lang] as Record<string, string>)[key] ?? EXTRA[lang][key] ?? (EN as Record<string, string>)[key] ?? EXTRA.en[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
    return text;
  }

  /** Nombre au pluriel : clé + « .one » ou « .other ». */
  plural(key: string, n: number): string {
    return this.t(`${key}.${n === 1 ? 'one' : 'other'}` as TextKey, { n });
  }

  private apply() {
    const root = globalThis.document?.documentElement;
    if (!root) return;
    root.lang = this.lang();
    root.dir = this.dir();
  }
}

function readLang(): SiteLang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'fr' || saved === 'ar') return saved;
  } catch { /* stockage indisponible */ }
  return 'en';
}
