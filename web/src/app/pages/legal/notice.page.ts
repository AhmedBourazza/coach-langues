import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LegalService } from '../../core/legal';

/** Mentions légales (loi n° 2004-575 du 21 juin 2004, dite LCEN). */
@Component({
  selector: 'app-notice',
  imports: [RouterLink],
  template: `
    <article class="legal-page">
      <span class="eyebrow">Informations légales</span>
      <h1>Mentions légales</h1>

      @if (legal.info(); as i) {
        <section>
          <h2>Éditeur</h2>
          @if (anonymous()) {
            <p>Réplique est édité par un particulier, à titre non professionnel. Conformément à la loi (LCEN, art. 6),
              son identité et son adresse ont été communiquées à l’hébergeur, qui les tient à la disposition des autorités.</p>
          } @else {
            <dl class="facts">
              <dt>Nom</dt><dd>{{ i.publisherName ?? todo }}</dd>
              @if (i.publisherStatus) { <dt>Statut</dt><dd>{{ i.publisherStatus }}</dd> }
              <dt>Adresse</dt><dd>{{ i.publisherAddress ?? todo }}</dd>
              @if (i.siret) { <dt>SIRET</dt><dd>{{ i.siret }}</dd> }
            </dl>
          }
          <dl class="facts">
            <dt>Contact</dt>
            <dd>@if (i.contactEmail) { <a [href]="'mailto:' + i.contactEmail">{{ i.contactEmail }}</a> } @else { {{ todo }} }</dd>
            <dt>Directeur de la publication</dt><dd>{{ i.publicationDirector ?? i.publisherName ?? todo }}</dd>
          </dl>
        </section>

        <section>
          <h2>Hébergeur</h2>
          <dl class="facts">
            <dt>Nom</dt><dd>{{ i.hostName ?? todo }}</dd>
            <dt>Adresse</dt><dd>{{ i.hostAddress ?? todo }}</dd>
            @if (i.hostPhone) { <dt>Téléphone</dt><dd>{{ i.hostPhone }}</dd> }
          </dl>
        </section>
      } @else {
        <p class="muted">Chargement…</p>
      }

      <section>
        <h2>Intelligence artificielle</h2>
        <p>Les partenaires de scène, corrections et critiques sont générés par une intelligence artificielle
          (règlement européen sur l’IA, art. 50). Ils peuvent contenir des erreurs.</p>
      </section>

      <section>
        <h2>Propriété intellectuelle</h2>
        <p>Le nom Réplique, le logo, les textes, le design et les illustrations du site sont protégés. Toute reproduction
          sans autorisation est interdite.</p>
      </section>

      <section>
        <h2>Signaler un contenu ou un problème</h2>
        <p>Écris à l’adresse de contact ci-dessus. Pour tes données personnelles, consulte la
          <a routerLink="/confidentialite">politique de confidentialité</a>.</p>
      </section>
    </article>
  `,
})
export class NoticePage {
  legal = inject(LegalService);
  todo = '[à renseigner]';
  constructor() { this.legal.load(); }

  /** Éditeur particulier non professionnel sans adresse publiée : anonymat permis par la LCEN. */
  anonymous = computed(() => {
    const i = this.legal.info();
    return !!i && !i.publisherAddress && /particulier/i.test(i.publisherStatus ?? '');
  });
}
