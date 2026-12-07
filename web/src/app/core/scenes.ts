import { CefrLevel, Scenario } from './models';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';

/**
 * Photo de chaque scène (nom du fichier dans public/images, largeur d'origine en pixels) ; titres, descriptions et
 * personnages sont dans les traductions (scene.<slug>.*).
 */
const IMAGES: Record<string, readonly [name: string, width: number]> = {
  restaurant: ['restaurant', 1672],
  hotel: ['hotel', 1536],
  directions: ['directions', 1200],
  doctor: ['doctor', 1200],
  'job-interview': ['interview', 1535],
  bank: ['bank', 1200],
  'small-talk': ['cafe', 1536],
  complaint: ['complaint', 1200],
};
const DEFAULT_IMAGE = ['friends', 1024] as const;

export const sceneImage = (slug: string) => `images/${(IMAGES[slug] ?? DEFAULT_IMAGE)[0]}.webp`;

/**
 * Versions réduites de chaque photo (320 et 640 px de large, à côté de l'originale) : avec l'attribut sizes de
 * l'image, le navigateur télécharge la plus petite qui reste nette à la taille affichée. Une vignette de 48 px ne
 * charge plus une photo de 200 Ko.
 */
export const imageSrcset = (name: string, width: number) =>
  `images/${name}-320.webp 320w, images/${name}-640.webp 640w, images/${name}.webp ${width}w`;
export const sceneSrcset = (slug: string) => imageSrcset(...(IMAGES[slug] ?? DEFAULT_IMAGE));

/** Texte d'une scène dans la langue du site (repli : texte renvoyé par l'API, ou « Partenaire »). */
export function sceneText(i18n: I18n, slug: string, field: 'title' | 'desc' | 'role' | 'alt', fallback = ''): string {
  if (!IMAGES[slug]) return field === 'role' ? i18n.t('scene.fallback.role') : fallback;
  return i18n.t(`scene.${slug}.${field}` as TextKey);
}

const ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

/** Vrai si la scène vise un niveau supérieur à celui de l'apprenant. */
export const isAboveLevel = (s: Scenario, level: CefrLevel | undefined) =>
  ORDER.indexOf(s.minLevel) > ORDER.indexOf(level ?? 'A1');
