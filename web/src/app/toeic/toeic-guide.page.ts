import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, registerTexts } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { GUIDE_AR, GUIDE_EN, GUIDE_FR, GuideKey } from '../core/i18n/toeic-guide';
import { IconComponent } from '../core/icon.component';
import { LEVELS, PARTS, partName, scrollTop, tk } from './toeic';
import { ToeicAnswerSheetArtComponent, ToeicDeskArtComponent, ToeicPartArtComponent } from './toeic-art';
import { ToeicBackComponent } from './toeic-ui';

// Textes de la page, chargés avec elle.
registerTexts({ en: GUIDE_EN, fr: GUIDE_FR, ar: GUIDE_AR });

/** Temps conseillé par partie du Reading (minutes) : un repère de préparation, présenté comme tel. */
const READING_PACE: Record<number, number> = { 5: 10, 6: 8, 7: 55 };

const SOURCES = [
  { key: 'guide.source.handbook', url: 'https://www.ets.org/pdfs/toeic/toeic-listening-reading-test-examinee-handbook.pdf' },
  { key: 'guide.source.day', url: 'https://www.ets.org/toeic/test-takers/test-day.html' },
  { key: 'guide.source.cefr', url: 'https://www.ets.org/pdfs/toeic/toeic-mapping-cefr-reference.pdf' },
  { key: 'guide.source.descriptors', url: 'https://www.ets.org/pdfs/toeic/toeic-listening-reading-score-descriptors.pdf' },
] as const;

/**
 * L'examen expliqué, du plus utile au plus secondaire : le format en cinq chiffres, le déroulé en frise, les 7 parties
 * (une ligne chacune, le détail et l'illustration à la demande), puis, repliés, le jour J et l'après (résultats,
 * validité, CECRL), et les questions fréquentes. Les illustrations sont dessinées pour l'application : les photos sont
 * interdites en salle et les documents d'ETS sont protégés.
 */
@Component({
  selector: 'app-toeic-guide',
  imports: [RouterLink, IconComponent, ToeicBackComponent, ToeicPartArtComponent, ToeicAnswerSheetArtComponent, ToeicDeskArtComponent],
  template: `
    <header class="tx-head page-head tx-intent-head" data-mode="learn">
      <app-tx-back to="/toeic/apprendre" label="toeic.nav.course" />
      <h1>{{ g('guide.title') }}</h1>
    </header>

    <!-- 1. Le format officiel, en cinq chiffres. -->
    <section class="tx-guide-facts" [attr.aria-label]="g('guide.toc.facts')">
      <ul>
        <li><strong>200</strong><span>{{ g('guide.fact.questions') }}</span></li>
        <li><strong>≈ 2 h</strong><span>{{ g('guide.fact.duration') }}</span></li>
        <li><strong>2</strong><span>{{ g('guide.fact.sections') }}</span></li>
        <li><strong>10–990</strong><span>{{ g('guide.fact.score') }}</span></li>
        <li><strong>0</strong><span>{{ g('guide.fact.penalty') }}</span></li>
      </ul>
    </section>

    <!-- 2. Le déroulé, en frise. -->
    <section class="tx-section" id="tx-g-flow">
      <h2>{{ g('guide.flow.title') }}</h2>
      <ol class="tx-flow">
        <li class="tx-flow-step" data-step="admin" [style.--grow]="30">
          <span class="tx-flow-bar" aria-hidden="true"></span>
          <strong>{{ g('guide.flow.admin') }}</strong>
          <small class="muted">{{ g('guide.flow.adminDetail') }}</small>
        </li>
        @for (s of sections; track s.key) {
          <li class="tx-flow-step" [attr.data-step]="s.key" [style.--grow]="s.minutes">
            <span class="tx-flow-bar" aria-hidden="true"></span>
            <strong>{{ g(s.title) }}</strong>
            <small class="muted">{{ g(s.detail) }}</small>
            <ol class="tx-flow-parts">
              @for (p of s.parts; track p.part) {
                <li [style.--grow]="s.key === 'reading' ? pace(p.part) : p.questions">
                  <a [href]="'#tx-g-part-' + p.part" (click)="jump($event, 'part-' + p.part)">{{ g('guide.part.label', { n: p.part }) }}</a>
                  <small>{{ g('guide.flow.questions', { n: p.questions }) }}</small>
                  @if (s.key === 'reading') { <small class="pace">≈ {{ i18n.t('toeic.minutes', { n: pace(p.part) }) }}</small> }
                </li>
              }
            </ol>
          </li>
        }
      </ol>
      <p class="muted small">{{ g('guide.flow.readingPace') }}</p>
      <p class="tx-guide-note"><app-icon name="volume" [size]="18" /> <span>{{ g('guide.flow.directions') }}</span></p>
    </section>

    <!-- 3. Les sept parties : une ligne chacune (ce qu'on fait, combien de questions), le détail à la demande. -->
    <section class="tx-section" id="tx-g-parts">
      <h2>{{ g('guide.parts.title') }}</h2>
      @for (s of sections; track s.key) {
        <h3 class="tx-pick-group" [attr.data-section]="s.key">{{ g(s.title) }}</h3>
        <div class="tx-part-lines">
          @for (p of s.parts; track p.part) {
            <details class="tx-part-line" [id]="'tx-g-part-' + p.part" [attr.data-section]="s.key">
              <summary>
                <span class="tx-pick-num" aria-hidden="true">{{ p.part }}</span>
                <span class="tx-part-line-text">
                  <strong><span class="sr-only">{{ g('guide.part.label', { n: p.part }) }} · </span>{{ i18n.t(partName(p.part)) }}</strong>
                  <small>{{ g(gk('guide.part.' + p.part + '.do')) }}</small>
                </span>
                <span class="tx-count">{{ g('guide.parts.count', { n: p.questions }) }}</span>
              </summary>
              <div class="tx-part-line-body">
                <app-tx-part-art [part]="p.part" />
                <dl class="tx-part-facts">
                  <div><dt>{{ g('guide.parts.see') }}</dt><dd>{{ g(gk('guide.part.' + p.part + '.see')) }}</dd></div>
                  <div><dt>{{ g('guide.parts.tip') }}</dt><dd>{{ g(gk('guide.part.' + p.part + '.tip')) }}</dd></div>
                  <div><dd><a class="link" [routerLink]="['/toeic/apprendre', p.part]">{{ i18n.t('toeic.learn.learnPart', { n: p.part }) }}</a></dd></div>
                </dl>
              </div>
            </details>
          }
        </div>
      }
    </section>

    <!-- 4. Le jour J et l'après : utiles, mais pas tout de suite. -->
    <details class="tx-fold" id="tx-g-day">
      <summary><h2>{{ g('guide.day.title') }}</h2></summary>
      <div class="tx-day">
        @for (col of day; track col.key) {
          <div class="tx-day-col">
            <h3>{{ g(gk('guide.day.' + col.key)) }}</h3>
            <ul>
              @for (n of col.items; track n) { <li>{{ g(gk('guide.day.' + col.key + '.' + n)) }}</li> }
            </ul>
          </div>
        }
      </div>
      <div class="tx-day-art">
        <figure><app-tx-desk-art [label]="g('guide.day.deskAlt')" /></figure>
        <figure><app-tx-answer-sheet-art [label]="g('guide.day.sheetAlt')" /></figure>
      </div>
      <p class="muted small">{{ g('guide.day.drawings') }}</p>
    </details>

    <details class="tx-fold" id="tx-g-after">
      <summary><h2>{{ g('guide.after.title') }}</h2></summary>
      <dl class="tx-after">
        <div><dt>{{ g('guide.after.results') }}</dt><dd>{{ g('guide.after.resultsText') }}</dd></div>
        <div><dt>{{ g('guide.after.report') }}</dt><dd>{{ g('guide.after.reportText') }}</dd></div>
        <div><dt>{{ g('guide.after.validity') }}</dt><dd>{{ g('guide.after.validityText') }}</dd></div>
      </dl>
      <h3>{{ g('guide.after.cefr') }}</h3>
      <div class="tx-table-wrap">
        <table class="tx-cefr-table">
          <thead><tr><th scope="col">{{ g('guide.after.cefrLevel') }}</th><th scope="col">{{ g('guide.after.cefrMin') }}</th></tr></thead>
          <tbody>
            @for (l of levels; track l.level) {
              <tr>
                <th scope="row"><span class="tx-level-badge" [attr.data-level]="l.level">{{ l.level }}</span> {{ i18n.t(tk('toeic.level.name.' + l.level)) }}</th>
                <td>{{ l.min }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="muted small">{{ g('guide.after.cefrNote') }}</p>
    </details>

    <!-- 5. Questions fréquentes, repliées elles aussi. -->
    <details class="tx-fold" id="tx-g-faq">
      <summary><h2>{{ g('guide.faq.title') }}</h2></summary>
      <div class="tx-faq">
        @for (n of faq; track n) {
          <details>
            <summary>{{ g(gk('guide.faq.' + n + '.q')) }}</summary>
            <p>{{ g(gk('guide.faq.' + n + '.a')) }}</p>
          </details>
        }
      </div>
    </details>

    <div class="tx-row-actions tx-guide-cta">
      <a routerLink="/toeic/pratiquer" class="primary"><app-icon name="target" [size]="18" /> {{ g('guide.cta.practice') }}</a>
      <a routerLink="/toeic/se-tester" class="secondary"><app-icon name="trophy" [size]="18" /> {{ g('guide.cta.exam') }}</a>
    </div>

    <footer class="tx-sources">
      <h2>{{ g('guide.sources') }}</h2>
      <ul>
        @for (s of sources; track s.key) { <li><a [href]="s.url" target="_blank" rel="noopener">{{ g(s.key) }}</a></li> }
      </ul>
      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    </footer>
  `,
})
export class ToeicGuidePage implements OnInit {
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly partName = partName;
  protected readonly gk = (key: string) => key as GuideKey;
  readonly sources = SOURCES;
  readonly levels = LEVELS;
  readonly faq = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  readonly day = [
    { key: 'before', items: [1, 2, 3] },
    { key: 'room', items: [1, 2, 3, 4, 5] },
    { key: 'during', items: [1, 2, 3, 4] },
  ];
  readonly sections = [
    { key: 'listening', minutes: 45, title: 'guide.flow.listening', detail: 'guide.flow.listeningDetail', parts: PARTS.filter(p => p.section === 'listening') },
    { key: 'reading', minutes: 75, title: 'guide.flow.reading', detail: 'guide.flow.readingDetail', parts: PARTS.filter(p => p.section === 'reading') },
  ] as const;

  ngOnInit() {
    scrollTop();
  }

  /** Texte de la page (ses clés sont enregistrées au chargement, hors des clés du site). */
  g(key: GuideKey, params?: Record<string, string | number>) {
    return this.i18n.t(key as unknown as TextKey, params);
  }

  pace(part: number) {
    return READING_PACE[part] ?? 0;
  }

  /** Frise : défile jusqu'à la partie (et l'ouvre) sans changer d'adresse (le routeur ne gère pas les ancres ici). */
  jump(event: Event, id: string) {
    event.preventDefault();
    const target = document.getElementById(`tx-g-${id}`);
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    const smooth = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}
