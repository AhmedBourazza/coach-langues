import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, registerTexts } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { GUIDE_AR, GUIDE_EN, GUIDE_FR, GuideKey } from '../core/i18n/toeic-guide';
import { IconComponent } from '../core/icon.component';
import { LEVELS, PARTS, partName, scrollTop, tk } from './toeic';
import { ToeicAnswerSheetArtComponent, ToeicDeskArtComponent, ToeicPartArtComponent } from './toeic-art';
import { ToeicNavComponent } from './toeic-ui';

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
 * L'examen expliqué : les chiffres clés, le déroulé minuté, les 7 parties illustrées, le jour J, l'après (résultats,
 * validité, CECRL) et les questions fréquentes. Les illustrations sont dessinées pour l'application : les photos sont
 * interdites en salle et les documents d'ETS sont protégés.
 */
@Component({
  selector: 'app-toeic-guide',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicPartArtComponent, ToeicAnswerSheetArtComponent, ToeicDeskArtComponent],
  template: `
    <header class="tx-head page-head">
      <h1>{{ g('guide.title') }}</h1>
      <p class="page-sub">{{ g('guide.sub') }}</p>
    </header>
    <app-toeic-nav />

    <nav class="tx-toc" [attr.aria-label]="g('guide.toc')">
      @for (s of toc; track s) {
        <a [href]="'#tx-g-' + s" (click)="jump($event, s)">{{ g(gk('guide.toc.' + s)) }}</a>
      }
    </nav>

    <section class="tx-guide-facts" id="tx-g-facts" [attr.aria-label]="g('guide.toc.facts')">
      <ul>
        <li><strong>200</strong><span>{{ g('guide.fact.questions') }}</span></li>
        <li><strong>≈ 2 h</strong><span>{{ g('guide.fact.duration') }}</span></li>
        <li><strong>2</strong><span>{{ g('guide.fact.sections') }}</span></li>
        <li><strong>10–990</strong><span>{{ g('guide.fact.score') }}</span></li>
        <li><strong>0</strong><span>{{ g('guide.fact.penalty') }}</span></li>
      </ul>
    </section>

    <section class="card tx-section" id="tx-g-flow">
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

    <section class="tx-section" id="tx-g-parts">
      <h2>{{ g('guide.parts.title') }}</h2>
      @for (s of sections; track s.key) {
        <h3 class="tx-chapter">{{ g(s.title) }}</h3>
        <div class="tx-part-guides">
          @for (p of s.parts; track p.part) {
            <article class="card tx-part-guide" [id]="'tx-g-part-' + p.part" [attr.data-section]="s.key">
              <app-tx-part-art [part]="p.part" />
              <div class="tx-part-guide-text">
                <h4><span class="tx-part-chip">{{ g('guide.part.label', { n: p.part }) }}</span> {{ i18n.t(partName(p.part)) }}</h4>
                <p class="tx-count">{{ g('guide.parts.count', { n: p.questions }) }}</p>
                <dl>
                  <div><dt>{{ g('guide.parts.see') }}</dt><dd>{{ g(gk('guide.part.' + p.part + '.see')) }}</dd></div>
                  <div><dt>{{ g('guide.parts.do') }}</dt><dd>{{ g(gk('guide.part.' + p.part + '.do')) }}</dd></div>
                  <div class="tip"><dt>{{ g('guide.parts.tip') }}</dt><dd>{{ g(gk('guide.part.' + p.part + '.tip')) }}</dd></div>
                </dl>
                <a class="link" routerLink="/toeic/entrainement" [queryParams]="{ ref: 'part:' + p.part }">{{ g('guide.parts.practice', { n: p.part }) }} →</a>
              </div>
            </article>
          }
        </div>
      }
    </section>

    <section class="card tx-section" id="tx-g-day">
      <h2>{{ g('guide.day.title') }}</h2>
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
    </section>

    <section class="card tx-section" id="tx-g-after">
      <h2>{{ g('guide.after.title') }}</h2>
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
    </section>

    <section class="tx-section" id="tx-g-faq">
      <h2>{{ g('guide.faq.title') }}</h2>
      <div class="tx-faq">
        @for (n of faq; track n) {
          <details class="card">
            <summary>{{ g(gk('guide.faq.' + n + '.q')) }}</summary>
            <p>{{ g(gk('guide.faq.' + n + '.a')) }}</p>
          </details>
        }
      </div>
    </section>

    <section class="tx-action-card tx-guide-cta" style="--tx-c: var(--tx-practice)">
      <h2>{{ g('guide.cta.title') }}</h2>
      <p>{{ g('guide.cta.text') }}</p>
      <div class="tx-row-actions">
        <a routerLink="/toeic/entrainement" class="primary"><app-icon name="cards" [size]="18" /> {{ g('guide.cta.practice') }}</a>
        <a routerLink="/toeic/examens" class="secondary"><app-icon name="trophy" [size]="18" /> {{ g('guide.cta.exam') }}</a>
      </div>
    </section>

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
  readonly toc = ['facts', 'flow', 'parts', 'day', 'after', 'faq'];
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

  /** Sommaire : défile jusqu'à la rubrique sans changer d'adresse (le routeur ne gère pas les ancres ici). */
  jump(event: Event, id: string) {
    event.preventDefault();
    const target = document.getElementById(`tx-g-${id}`);
    if (!target) return;
    const smooth = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}
