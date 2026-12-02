import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LEGAL_VERSION_LABEL, LegalService } from '../../core/legal';

/** Politique de confidentialité (RGPD art. 12 à 14, AI Act art. 50). */
@Component({
  selector: 'app-privacy',
  imports: [RouterLink],
  template: `
    <article class="legal-page">
      <span class="eyebrow">Version du {{ version }}</span>
      <h1>Confidentialité</h1>

      <aside class="tldr" aria-label="En bref">
        <h2>En bref</h2>
        <ul>
          <li>On ne garde que ce qu'il faut pour te faire pratiquer&nbsp;: ton compte, tes scènes, ton carnet.</li>
          <li><strong>Tes partenaires de scène sont une intelligence artificielle.</strong> Tes messages et ta voix passent
            par un prestataire technique, uniquement pour produire la réponse.</li>
          <li>Ta voix n'est jamais enregistrée chez nous&nbsp;: seule la transcription rejoint ton script.</li>
          <li>Ni publicité, ni revente, ni traceur publicitaire.</li>
          <li>Tu peux <a routerLink="/compte">télécharger ou supprimer toutes tes données</a> quand tu veux.</li>
        </ul>
      </aside>

      <section>
        <h2>1. Qui est responsable de tes données&nbsp;?</h2>
        <p>Le responsable du traitement est <strong>{{ v('publisherName', 'l’éditeur de Réplique') }}</strong>
          (voir les <a routerLink="/mentions-legales">mentions légales</a>).
          Pour toute question ou demande&nbsp;: <a [href]="mailto()">{{ v('contactEmail', '[e-mail de contact à renseigner]') }}</a>.</p>
      </section>

      <section>
        <h2>2. Quelles données, et pourquoi&nbsp;?</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Données</th><th>Pourquoi</th><th>Base légale (RGPD art. 6)</th></tr></thead>
            <tbody>
              <tr><td><strong>Compte</strong>&nbsp;: e-mail, prénom, mot de passe (haché, jamais lisible)</td>
                <td>Te connecter, sécuriser ton compte</td><td>Exécution du contrat</td></tr>
              <tr><td><strong>Profil</strong>&nbsp;: langues, niveau, objectif</td>
                <td>Adapter les scènes à ton niveau</td><td>Exécution du contrat</td></tr>
              <tr><td><strong>Scènes</strong>&nbsp;: messages écrits, transcriptions des appels, corrections, critiques, scores, carnet de vocabulaire</td>
                <td>Faire fonctionner les scènes, te montrer tes progrès</td><td>Exécution du contrat</td></tr>
              <tr><td><strong>Voix</strong>&nbsp;: le son de ta dictée ou de ton appel</td>
                <td>Transcrire ce que tu dis et faire répondre ton partenaire, en direct</td><td>Exécution du contrat, à ta demande</td></tr>
              <tr><td><strong>Technique</strong>&nbsp;: adresse IP, dates de connexion, compteurs d'utilisation, tentatives de connexion échouées</td>
                <td>Sécurité, lutte contre les abus, limites de l'offre gratuite</td><td>Intérêt légitime</td></tr>
            </tbody>
          </table>
        </div>
        <p class="muted">Évite de partager dans tes scènes des informations sensibles (santé, opinions, coordonnées
          bancaires…)&nbsp;: elles ne sont pas nécessaires pour pratiquer.</p>
      </section>

      <section>
        <h2>3. Un partenaire joué par une intelligence artificielle</h2>
        <p>Les personnages des scènes, les corrections, les critiques et les traductions sont <strong>générés
          automatiquement par une intelligence artificielle</strong>. Ils peuvent contenir des erreurs.</p>
        <p>Les scores et corrections sont de simples indications pour t'entraîner&nbsp;: aucune décision ayant un effet
          juridique ou important pour toi n'est prise automatiquement (RGPD art. 22).</p>
      </section>

      <section>
        <h2>4. Qui reçoit tes données&nbsp;?</h2>
        <p>Personne ne les achète&nbsp;: nous ne vendons ni ne louons aucune donnée. Seuls nos prestataires techniques
          (sous-traitants) y accèdent, uniquement pour faire fonctionner le service et selon nos instructions&nbsp;:</p>
        <ul>
          <li><strong>L'hébergeur</strong> du site et de la base de données{{ host() }}.</li>
          <li><strong>Le prestataire de modèles de langage et de voix</strong>, qui reçoit le texte de tes répliques,
            le son de ta voix pendant une dictée ou un appel, et le contexte de la scène, pour produire la réponse.
            Il n'est pas autorisé à les utiliser pour entraîner ses modèles. Il peut les garder une durée limitée pour
            détecter les abus.</li>
        </ul>
        <p>Nous pouvons aussi devoir répondre à une demande d'une autorité, dans le cadre prévu par la loi.</p>
      </section>

      <section>
        <h2>5. Transferts hors de l'Union européenne</h2>
        <p>Le prestataire de modèles de langage et de voix est établi aux <strong>États-Unis</strong>. Ces transferts
          sont encadrés par la décision d'adéquation de la Commission européenne du 10 juillet 2023
          (« Data Privacy Framework ») et, à défaut, par les clauses contractuelles types de la Commission.
          Tu peux nous en demander une copie.</p>
      </section>

      <section>
        <h2>6. Combien de temps&nbsp;?</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Données</th><th>Durée</th></tr></thead>
            <tbody>
              <tr><td>Compte, profil, scènes, carnet</td>
                <td>Jusqu'à la suppression de ton compte. Sans activité pendant <strong>{{ years() }}</strong>, le compte
                  et tout son contenu sont supprimés automatiquement.</td></tr>
              <tr><td>Son de ta voix</td><td>Jamais conservé par nous (traité en direct)</td></tr>
              <tr><td>Tentatives de connexion échouées</td><td>15 minutes, effacées au plus tard le lendemain</td></tr>
              <tr><td>Journaux techniques du serveur</td><td>12 mois au plus</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>7. Ce qui est stocké sur ton appareil</h2>
        <p>Réplique n'utilise <strong>aucun cookie publicitaire ni outil de mesure d'audience</strong>.
          Ton navigateur garde seulement, dans son stockage local&nbsp;:</p>
        <ul>
          <li>ton jeton de connexion (valable 7 jours, effacé quand tu te déconnectes)&nbsp;;</li>
          <li>tes réglages&nbsp;: lecture automatique, accord donné avant ton premier appel.</li>
        </ul>
        <p>Ces éléments sont strictement nécessaires au service que tu demandes&nbsp;: ils ne nécessitent pas de
          consentement (article 82 de la loi Informatique et Libertés).</p>
      </section>

      <section>
        <h2>8. Sécurité</h2>
        <p>Connexion chiffrée (HTTPS), mots de passe hachés, accès limité aux données, protection contre les tentatives
          de connexion répétées et contrôle de chaque accès&nbsp;: chacun ne voit que ses propres scènes.</p>
      </section>

      <section>
        <h2>9. Tes droits</h2>
        <p>Tu peux à tout moment&nbsp;:</p>
        <ul>
          <li><strong>accéder</strong> à tes données et les <strong>récupérer</strong> dans un format réutilisable
            (bouton «&nbsp;Télécharger mes données&nbsp;» dans <a routerLink="/compte">Mon compte</a>)&nbsp;;</li>
          <li>les <strong>corriger</strong> (page de profil)&nbsp;;</li>
          <li>les <strong>effacer</strong> en supprimant ton compte (<a routerLink="/compte">Mon compte</a>)&nbsp;;</li>
          <li>t'<strong>opposer</strong> à un traitement ou en demander la <strong>limitation</strong>&nbsp;;</li>
          <li>définir des <strong>directives</strong> sur le sort de tes données après ton décès.</li>
        </ul>
        <p>Écris-nous à <a [href]="mailto()">{{ v('contactEmail', '[e-mail de contact à renseigner]') }}</a>&nbsp;:
          nous répondons sous un mois. Si tu estimes que tes droits ne sont pas respectés, tu peux adresser une
          réclamation à la <a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.</p>
      </section>

      <section>
        <h2>10. Âge minimum</h2>
        <p>Réplique est réservé aux personnes de <strong>15 ans ou plus</strong>.</p>
      </section>

      <section>
        <h2>11. Modifications</h2>
        <p>Si cette politique change de façon importante, nous te préviendrons dans l'application avant que la
          nouvelle version s'applique.</p>
      </section>
    </article>
  `,
})
export class PrivacyPage {
  private legal = inject(LegalService);
  version = LEGAL_VERSION_LABEL;

  constructor() { this.legal.load(); }

  v(key: 'publisherName' | 'contactEmail', fallback: string) {
    return this.legal.info()?.[key] ?? fallback;
  }

  mailto = computed(() => {
    const email = this.legal.info()?.contactEmail;
    return email ? `mailto:${email}` : null;
  });

  host = computed(() => {
    const i = this.legal.info();
    if (!i?.hostName) return '';
    return ` (${i.hostName}${i.hostCountry ? ', ' + i.hostCountry : ''})`;
  });

  years = computed(() => {
    const days = this.legal.info()?.inactiveAccountDays ?? 730;
    return days % 365 === 0 ? `${days / 365} ans` : `${days} jours`;
  });
}
