import { Component, inject } from '@angular/core';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { scrollTop } from './toeic';
import { ToeicStarter } from './toeic-starter';
import { ToeicTopComponent } from './toeic-ui';

/** Test de positionnement : son déroulé en quatre lignes, puis le bouton. Il part du Profil et y revient. */
@Component({
  selector: 'app-toeic-placement',
  imports: [IconComponent, ToeicTopComponent],
  template: `
    <div class="tx-page tx-page-narrow">
      <app-tx-top space="profile" back="/toeic/profil" [backLabel]="i18n.t('toeic.nav.profile')" [heading]="i18n.t('toeic.kind.placement')"
                  [lead]="i18n.t('toeic.level.measureText')" />
      <section class="tx-setup">
        <ul class="tx-rules">
          <li>{{ i18n.t('toeic.placement.what') }}</li>
          <li>{{ i18n.t('toeic.session.rule.once') }}</li>
          <li>{{ i18n.t('toeic.placement.noFeedback') }}</li>
          <li>{{ i18n.t('toeic.placement.result') }}</li>
        </ul>
        <p class="muted small">{{ i18n.t('toeic.session.headphones') }}</p>
        <div class="tx-setup-go">
          <button type="button" class="primary" (click)="start({ kind: 'placement' })" [disabled]="busy()"><app-icon name="question" [size]="18" /> {{ i18n.t('toeic.placement.go') }}</button>
        </div>
        @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
      </section>
    </div>
  `,
})
export class ToeicPlacementPage extends ToeicStarter {
  i18n = inject(I18n);

  constructor() {
    super();
    scrollTop();
  }
}
