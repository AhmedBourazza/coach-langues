import { Component, computed, inject, input } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { I18n } from '../../core/i18n';
import { LegalService } from '../../core/legal';
import { LegalDoc, PRIVACY, TERMS } from './legal-content';
import { fillLegal, routeInternalLinks } from './legal-doc';

/** Page légale à sections (confidentialité, conditions) avec un encadré « En bref ». */
@Component({
  selector: 'app-legal-doc',
  template: `
    @let d = doc();
    <article class="legal-page" (click)="onClick($event)">
      <span class="eyebrow">{{ d.version }}</span>
      <h1>{{ d.title }}</h1>
      <aside class="tldr" [attr.aria-label]="d.tldrTitle">
        <h2>{{ d.tldrTitle }}</h2>
        <ul>@for (item of d.tldr; track $index) { <li [innerHTML]="fill(item)"></li> }</ul>
      </aside>
      @for (s of d.sections; track s.h) {
        <section>
          <h2>{{ s.h }}</h2>
          <div [innerHTML]="fill(s.html)"></div>
        </section>
      }
    </article>
  `,
})
export class LegalDocPage {
  private legal = inject(LegalService);
  private router = inject(Router);
  private i18n = inject(I18n);
  private kind = inject(ActivatedRoute).snapshot.data['doc'] as 'privacy' | 'terms';

  doc = computed<LegalDoc>(() => (this.kind === 'terms' ? TERMS : PRIVACY)[this.i18n.lang()]);

  constructor() { this.legal.load(); }

  fill(html: string) { return fillLegal(html, this.legal.info(), this.i18n); }
  onClick(e: MouseEvent) { routeInternalLinks(e, this.router); }
}
