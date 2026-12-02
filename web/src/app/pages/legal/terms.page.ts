import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LEGAL_VERSION_LABEL, LegalService } from '../../core/legal';

/** Conditions générales d'utilisation. */
@Component({
  selector: 'app-terms',
  imports: [RouterLink],
  template: `
    <article class="legal-page">
      <span class="eyebrow">Version du {{ version }}</span>
      <h1>Conditions d’utilisation</h1>

      <aside class="tldr" aria-label="En bref">
        <h2>En bref</h2>
        <ul>
          <li>Réplique t’aide à pratiquer une langue avec des partenaires joués par une <strong>intelligence artificielle</strong>.</li>
          <li>Il faut avoir <strong>15 ans ou plus</strong>.</li>
          <li>Les réponses et corrections peuvent contenir des erreurs&nbsp;: c’est un entraînement, pas un cours certifié.</li>
          <li>Pas de contenu illégal, haineux ou de données sensibles dans tes scènes.</li>
          <li>Tu peux supprimer ton compte à tout moment.</li>
        </ul>
      </aside>

      <section>
        <h2>1. Objet</h2>
        <p>Ces conditions encadrent l’utilisation de Réplique, service en ligne d’entraînement à l’oral et à l’écrit
          dans une langue étrangère, édité par {{ legal.info()?.publisherName ?? 'l’éditeur indiqué dans les mentions légales' }}
          (voir les <a routerLink="/mentions-legales">mentions légales</a>). Créer un compte vaut acceptation de ces conditions.</p>
      </section>

      <section>
        <h2>2. Ton compte</h2>
        <ul>
          <li>Tu dois avoir au moins 15 ans et donner une adresse e-mail valide.</li>
          <li>Ton mot de passe est personnel&nbsp;: garde-le secret. Préviens-nous si tu penses que ton compte a été utilisé sans toi.</li>
          <li>Un compte correspond à une seule personne.</li>
        </ul>
      </section>

      <section>
        <h2>3. Ce qu’est Réplique (et ce qu’il n’est pas)</h2>
        <p>Les personnages, réponses, corrections, critiques, traductions et scores sont <strong>générés automatiquement
          par une intelligence artificielle</strong>. Ils peuvent être inexacts ou incomplets. Ils servent à t’entraîner&nbsp;:
          ils ne remplacent ni un enseignant, ni une certification officielle, ni un conseil professionnel (médical,
          juridique, financier…), même dans une scène qui se passe chez le médecin ou à la banque.</p>
      </section>

      <section>
        <h2>4. Offre gratuite</h2>
        <p>L’offre gratuite comprend un nombre limité de scènes et de minutes d’appel par jour, affiché dans l’application.
          Ces limites peuvent évoluer&nbsp;; tout changement défavorable te sera annoncé à l’avance.</p>
      </section>

      <section>
        <h2>5. Bon usage</h2>
        <p>Il est interdit&nbsp;:</p>
        <ul>
          <li>d’écrire ou de dire des contenus illégaux, haineux, violents, harcelants ou à caractère sexuel impliquant des mineurs&nbsp;;</li>
          <li>de partager des données personnelles d’autres personnes, ou tes données sensibles (santé, opinions, coordonnées bancaires…)&nbsp;;</li>
          <li>de chercher à contourner les limites, à détourner le partenaire de son rôle, à accéder aux données d’autres
            utilisateurs ou à perturber le service (attaques, robots, extraction automatisée)&nbsp;;</li>
          <li>d’utiliser Réplique pour produire du contenu destiné à tromper ou nuire à autrui.</li>
        </ul>
      </section>

      <section>
        <h2>6. Ton contenu</h2>
        <p>Ce que tu écris ou dis t’appartient. Tu nous autorises seulement à le traiter pour faire fonctionner le service
          (réponses, corrections, script, carnet), comme décrit dans la <a routerLink="/confidentialite">politique de confidentialité</a>.
          Tu peux librement réutiliser les réponses obtenues pour ton apprentissage.</p>
        <p>Le nom Réplique, le logo, les textes et le design du site sont protégés&nbsp;: ne les reproduis pas sans autorisation.</p>
      </section>

      <section>
        <h2>7. Disponibilité et responsabilité</h2>
        <p>Nous faisons de notre mieux pour que Réplique fonctionne bien, sans pouvoir garantir l’absence d’interruptions
          (maintenance, panne d’un prestataire). Notre responsabilité ne peut pas être engagée pour une décision que tu
          prendrais sur la base d’une réponse générée. Rien dans ces conditions ne limite les droits que la loi te garantit
          en tant que consommateur.</p>
      </section>

      <section>
        <h2>8. Suspension et fin</h2>
        <p>Tu peux supprimer ton compte à tout moment depuis <a routerLink="/compte">Mon compte</a>. En cas de manquement
          grave à ces conditions, nous pouvons suspendre ou supprimer un compte, après t’en avoir informé sauf urgence
          (sécurité, contenu manifestement illégal). Un compte inactif pendant 2 ans est supprimé automatiquement.</p>
      </section>

      <section>
        <h2>9. Modifications</h2>
        <p>Si ces conditions changent de façon importante, nous te préviendrons dans l’application avant leur entrée en
          vigueur. Tu pourras alors les accepter ou supprimer ton compte.</p>
      </section>

      <section>
        <h2>10. Litiges</h2>
        <p>Ces conditions sont soumises au droit français. En cas de souci, écris-nous d’abord à
          {{ legal.info()?.contactEmail ?? '[e-mail de contact à renseigner]' }}&nbsp;: nous chercherons une solution amiable.
          À défaut, le litige sera porté devant les tribunaux compétents. Avant l’ouverture d’une offre payante, un
          médiateur de la consommation sera indiqué ici.</p>
      </section>
    </article>
  `,
})
export class TermsPage {
  legal = inject(LegalService);
  version = LEGAL_VERSION_LABEL;
  constructor() { this.legal.load(); }
}
