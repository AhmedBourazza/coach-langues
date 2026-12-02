import { CefrLevel, Scenario } from './models';

/** Ce que le front sait de chaque scène : personnage joué par le partenaire et photo. */
interface SceneMeta {
  role: string;
  img: string;
  alt: string;
}

const SCENES: Record<string, SceneMeta> = {
  restaurant: { role: 'Le serveur', img: 'images/restaurant.webp', alt: 'Un serveur prend la commande de trois clients dans un café' },
  hotel: { role: 'La réception', img: 'images/hotel.webp', alt: 'Un voyageur tend une carte à la réceptionniste d’un hôtel' },
  directions: { role: 'Un passant', img: 'images/directions.webp', alt: 'Un homme consulte un plan devant un vieux mur de pierre' },
  doctor: { role: 'La médecin', img: 'images/doctor.webp', alt: 'Une patiente explique ses symptômes à une médecin' },
  'job-interview': { role: 'La recruteuse', img: 'images/interview.webp', alt: 'Une candidate serre la main d’un recruteur' },
  bank: { role: 'Le conseiller', img: 'images/bank.webp', alt: 'Un conseiller montre un écran d’ordinateur à un client' },
  'small-talk': { role: 'Une collègue', img: 'images/cafe.webp', alt: 'Quatre collègues discutent à la table d’un café' },
  complaint: { role: 'Service client', img: 'images/complaint.webp', alt: 'Une conseillère du service client avec un casque' },
};

const FALLBACK: SceneMeta = { role: 'Partenaire', img: 'images/friends.webp', alt: '' };

export const sceneMeta = (slug: string): SceneMeta => SCENES[slug] ?? FALLBACK;

const ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

/** Vrai si la scène vise un niveau supérieur à celui de l'apprenant. */
export const isAboveLevel = (s: Scenario, level: CefrLevel | undefined) =>
  ORDER.indexOf(s.minLevel) > ORDER.indexOf(level ?? 'A1');
