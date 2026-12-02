import { CefrLevel, Scenario } from './models';
import { I18n } from './i18n';
import { TextKey } from './i18n/en';

/** Photo de chaque scène ; titres, descriptions et personnages sont dans les traductions (scene.<slug>.*). */
const IMAGES: Record<string, string> = {
  restaurant: 'images/restaurant.webp',
  hotel: 'images/hotel.webp',
  directions: 'images/directions.webp',
  doctor: 'images/doctor.webp',
  'job-interview': 'images/interview.webp',
  bank: 'images/bank.webp',
  'small-talk': 'images/cafe.webp',
  complaint: 'images/complaint.webp',
};

export const sceneImage = (slug: string) => IMAGES[slug] ?? 'images/friends.webp';

/** Texte d'une scène dans la langue du site (repli : texte renvoyé par l'API, ou « Partenaire »). */
export function sceneText(i18n: I18n, slug: string, field: 'title' | 'desc' | 'role' | 'alt', fallback = ''): string {
  if (!IMAGES[slug]) return field === 'role' ? i18n.t('scene.fallback.role') : fallback;
  return i18n.t(`scene.${slug}.${field}` as TextKey);
}

const ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

/** Vrai si la scène vise un niveau supérieur à celui de l'apprenant. */
export const isAboveLevel = (s: Scenario, level: CefrLevel | undefined) =>
  ORDER.indexOf(s.minLevel) > ORDER.indexOf(level ?? 'A1');
