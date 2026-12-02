import { Component, inject, input } from '@angular/core';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { Correction } from '../core/models';

/** Liste de corrections au stylo rouge (faute) ou orange (plus naturel), réutilisée par les jeux. */
@Component({
  selector: 'app-fixes',
  imports: [IconComponent],
  template: `
    @if (items().length) {
      <div class="sc-fixes">
        @for (c of items(); track $index) {
          <div class="sc-fix" [class.suggestion]="c.kind === 'suggestion'">
            <p><s>{{ c.original }}</s> <app-icon name="send" [size]="14" /> <strong>{{ c.corrected }}</strong></p>
            <p class="why" dir="auto">{{ c.explanation }}</p>
          </div>
        }
      </div>
    }
  `,
})
export class FixesComponent {
  i18n = inject(I18n);
  items = input<Correction[]>([]);
}
