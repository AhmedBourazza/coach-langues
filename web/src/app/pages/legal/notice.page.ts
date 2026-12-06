import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { I18n } from '../../core/i18n';
import { LegalService } from '../../core/legal';
import { NOTICE } from './legal-content';
import { routeInternalLinks } from './legal-doc';

/** Mentions légales (loi n° 2004-575 du 21 juin 2004, dite LCEN). */
@Component({
  selector: 'app-notice',
  template: `
    @let t = text();
    <article class="legal-page" (click)="onClick($event)">
      <span class="eyebrow">{{ t.eyebrow }}</span>
      <h1>{{ t.title }}</h1>

      @if (legal.info(); as i) {
        <section>
          <h2>{{ t.publisher }}</h2>
          @if (anonymous()) {
            <p>{{ t.anonymous }}</p>
          } @else {
            <dl class="facts">
              <dt>{{ t.name }}</dt><dd>{{ i.publisherName ?? t.todo }}</dd>
              @if (i.publisherStatus) { <dt>{{ t.status }}</dt><dd>{{ i.publisherStatus }}</dd> }
              <dt>{{ t.address }}</dt><dd>{{ i.publisherAddress ?? t.todo }}</dd>
              @if (i.siret) { <dt>{{ t.siret }}</dt><dd>{{ i.siret }}</dd> }
            </dl>
          }
          <dl class="facts">
            <dt>{{ t.contact }}</dt>
            <dd>@if (i.contactEmail) { <a [href]="'mailto:' + i.contactEmail">{{ i.contactEmail }}</a> } @else { {{ t.todo }} }</dd>
            <dt>{{ t.director }}</dt><dd>{{ i.publicationDirector ?? i.publisherName ?? t.todo }}</dd>
          </dl>
        </section>

        <section>
          <h2>{{ t.host }}</h2>
          <dl class="facts">
            <dt>{{ t.name }}</dt><dd>{{ i.hostName ?? t.todo }}</dd>
            <dt>{{ t.address }}</dt><dd>{{ i.hostAddress ?? t.todo }}</dd>
            @if (i.hostPhone) { <dt>{{ t.phone }}</dt><dd>{{ i.hostPhone }}</dd> }
          </dl>
        </section>
      } @else {
        <div role="status" [attr.aria-label]="i18n.t('load.legal')"><div class="skeleton sk-line w-30"></div><div class="skeleton sk-line w-70"></div><div class="skeleton sk-line w-50"></div></div>
      }

      <section><h2>{{ t.aiTitle }}</h2><p>{{ t.ai }}</p></section>
      <section><h2>{{ t.ipTitle }}</h2><p>{{ t.ip }}</p></section>
      <section><h2>{{ t.reportTitle }}</h2><p [innerHTML]="t.report"></p></section>
    </article>
  `,
})
export class NoticePage {
  legal = inject(LegalService);
  i18n = inject(I18n);
  private router = inject(Router);
  text = computed(() => NOTICE[this.i18n.lang()]);

  constructor() { this.legal.load(); }

  /** Éditeur particulier non professionnel sans adresse publiée : anonymat permis par la LCEN. */
  anonymous = computed(() => {
    const i = this.legal.info();
    return !!i && !i.publisherAddress && /particulier|individual/i.test(i.publisherStatus ?? '');
  });

  onClick(e: MouseEvent) { routeInternalLinks(e, this.router); }
}
