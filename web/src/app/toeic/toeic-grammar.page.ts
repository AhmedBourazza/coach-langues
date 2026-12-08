import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { CourseView, GrammarCheck, GrammarSheet, GrammarTheme, ToeicService, letter, scrollTop } from './toeic';
import { ToeicTopComponent } from './toeic-ui';

/** Texte sans casse ni accents, pour une recherche tolérante (« passif » trouve « Passif », « preterit » trouve « prétérit »). */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** La phrase d'une question, découpée autour du trou « ___ ». */
export function gapped(sentence: string): { before: string; after: string } {
  const i = sentence.indexOf('___');
  return i < 0 ? { before: sentence, after: '' } : { before: sentence.slice(0, i), after: sentence.slice(i + 3) };
}

// ---------- Le sommaire : les thèmes et leurs fiches ----------

/**
 * La grammaire du TOEIC, rangée par thème (les temps, la voix passive et les modaux, la phrase, les formes des mots…).
 * Une recherche filtre les fiches par titre et résumé ; un sommaire de thèmes permet d'y sauter directement.
 */
@Component({
  selector: 'app-toeic-grammar',
  imports: [RouterLink, IconComponent, ToeicTopComponent],
  template: `
    <div class="tx-page">
      <app-tx-top space="learn" back="/toeic/apprendre" [backLabel]="i18n.t('toeic.nav.course')" [heading]="i18n.t('toeic.grammar.title')"
                  [lead]="i18n.t('toeic.grammar.lead')" />
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (themes(); as all) {
        <div class="tx-gr-tools">
          <label class="tx-gr-search">
            <span>{{ i18n.t('toeic.grammar.search') }}</span>
            <span class="tx-gr-search-box">
              <app-icon name="search" [size]="18" />
              <input type="search" [value]="query()" (input)="query.set($any($event.target).value)" [placeholder]="i18n.t('toeic.grammar.searchPlaceholder')" />
            </span>
          </label>
          @if (!query()) {
            <nav class="tx-gr-toc" [attr.aria-label]="i18n.t('toeic.grammar.title')">
              @for (t of all; track t.id) { <button type="button" class="chip" (click)="jump(t.id)">{{ t.title }}</button> }
            </nav>
          }
        </div>

        @for (t of shown(); track t.id) {
          <section class="tx-block tx-gr-theme" [id]="'theme-' + t.id" [attr.aria-labelledby]="'tx-gr-' + t.id">
            <div class="tx-block-head">
              <h2 class="tx-kicker" [id]="'tx-gr-' + t.id">{{ t.title }}</h2>
              @if (!query()) { <span class="tx-count">{{ i18n.t('toeic.grammar.sheets', { n: t.sheets.length }) }}</span> }
            </div>
            <p class="tx-gr-theme-text">{{ t.summary }}</p>
            <ul class="tx-gr-sheets">
              @for (s of t.sheets; track s.id) {
                <li><a [routerLink]="['/toeic/grammaire', s.id]">
                  <span class="tx-gr-sheet-text"><strong>{{ s.title }}</strong><small>{{ s.summary }}</small></span>
                  <span class="tx-gr-level" [attr.title]="i18n.t('toeic.grammar.level', { level: s.level })">{{ s.level }}</span>
                </a></li>
              }
            </ul>
          </section>
        } @empty {
          <p class="muted">{{ i18n.t('toeic.grammar.none') }}</p>
        }
      } @else if (!error()) {
        <div class="skeleton tx-skel" aria-hidden="true"></div>
      }
    </div>
  `,
})
export class ToeicGrammarPage implements OnInit {
  private api = inject(ToeicService);
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);

  themes = signal<GrammarTheme[] | null>(null);
  error = signal<string | null>(null);
  query = signal('');

  /** Les thèmes dont au moins une fiche répond à la recherche, avec ces fiches seulement. */
  shown = computed(() => {
    // Un mot long est cherché sans sa dernière lettre : « passif » trouve « passive », « actif » trouve « active ».
    const words = fold(this.query()).split(/\s+/).filter(Boolean).map(w => (w.length >= 5 ? w.slice(0, -1) : w));
    const all = this.themes() ?? [];
    if (!words.length) return all;
    return all
      .map(t => ({ ...t, sheets: t.sheets.filter(s => words.every(w => fold(`${s.id.replace(/-/g, ' ')} ${s.title} ${s.summary} ${t.title}`).includes(w))) }))
      .filter(t => t.sheets.length);
  });

  async ngOnInit() {
    scrollTop();
    try { this.themes.set(await this.api.grammar()); }
    catch (e) { this.error.set(apiError(e)); return; }
    // Arrivée sur un thème depuis Apprendre (#tenses…).
    const f = this.route.snapshot.fragment;
    if (f) setTimeout(() => this.jump(f, false));
  }

  jump(id: string, smooth = true) {
    const target = document.getElementById(`theme-${id}`);
    if (!target) return;
    const motion = smooth && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    globalThis.scrollTo?.({ top: Math.max(0, target.getBoundingClientRect().top + globalThis.scrollY - 90), behavior: motion ? 'smooth' : 'auto' });
    target.querySelector<HTMLElement>('h2')?.setAttribute('tabindex', '-1');
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }
}

// ---------- Une fiche : la règle en détail ----------

/**
 * Une fiche : la règle expliquée par parties (texte, points, tableau, exemples traduits), les erreurs fréquentes, ce
 * qu'il faut repérer au TOEIC, puis trois questions corrigées aussitôt et le lien vers l'entraînement sur la notion.
 */
@Component({
  selector: 'app-toeic-grammar-sheet',
  imports: [RouterLink, IconComponent, ToeicTopComponent],
  template: `
    <div class="tx-page tx-page-narrow">
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
        <a routerLink="/toeic/grammaire" class="secondary">{{ i18n.t('toeic.grammar.title') }}</a>
      }
      @if (sheet(); as s) {
        <app-tx-top space="learn" back="/toeic/grammaire" [backLabel]="i18n.t('toeic.grammar.title')"
                    [eyebrow]="i18n.t('toeic.grammar.title') + ' · ' + s.theme" [heading]="s.title">
          <p class="tx-objective">{{ s.summary }}</p>
          <p class="tx-top-facts"><span>{{ i18n.t('toeic.grammar.level', { level: s.level }) }}</span></p>
        </app-tx-top>

        <article class="tx-gr-sheet">
          @for (sec of s.sections; track $index) {
            <section class="tx-gr-section">
              <h2>{{ sec.title }}</h2>
              @for (para of paragraphs(sec.body); track $index) { <p>{{ para }}</p> }
              @if (sec.points?.length) { <ul class="tx-gr-points">@for (p of sec.points; track $index) { <li>{{ p }}</li> }</ul> }
              @if (sec.table; as t) {
                <div class="tx-gr-table" tabindex="0" role="region" [attr.aria-label]="sec.title">
                  <table>
                    <thead><tr>@for (h of t.head; track $index) { <th scope="col">{{ h }}</th> }</tr></thead>
                    <tbody>@for (r of t.rows; track $index) { <tr>@for (c of r; track $index; let first = $first) { @if (first) { <th scope="row">{{ c }}</th> } @else { <td>{{ c }}</td> } }</tr> }</tbody>
                  </table>
                </div>
              }
              @if (sec.examples?.length) {
                <ul class="tx-gr-examples">
                  @for (x of sec.examples; track $index) {
                    <li><p class="en" lang="en">{{ x.en }}</p><p class="fr">{{ x.fr }}</p>@if (x.note) { <p class="note">{{ x.note }}</p> }</li>
                  }
                </ul>
              }
            </section>
          }

          @if (s.mistakes.length) {
            <section class="tx-gr-section">
              <h2>{{ i18n.t('toeic.grammar.mistakes') }}</h2>
              <ul class="tx-gr-mistakes">
                @for (m of s.mistakes; track $index) {
                  <li>
                    <p class="wrong"><app-icon name="x" [size]="16" /><span class="sr-only">{{ i18n.t('toeic.grammar.wrong') }} : </span><s lang="en">{{ m.wrong }}</s></p>
                    <p class="right"><app-icon name="check" [size]="16" /><span class="sr-only">{{ i18n.t('toeic.grammar.right') }} : </span><span lang="en">{{ m.right }}</span></p>
                    <p class="why">{{ m.why }}</p>
                  </li>
                }
              </ul>
            </section>
          }

          @if (s.toeic) {
            <aside class="tx-gr-toeic">
              <h2><app-icon name="target" [size]="18" /> {{ i18n.t('toeic.grammar.toeic') }}</h2>
              <p>{{ s.toeic }}</p>
            </aside>
          }

          @if (s.checks.length) {
            <section class="tx-gr-section" aria-labelledby="tx-gr-checks">
              <div class="tx-block-head">
                <h2 id="tx-gr-checks">{{ i18n.t('toeic.grammar.checks') }}</h2>
                @if (answered() === s.checks.length) {
                  <span class="tx-count" role="status">{{ i18n.t('toeic.grammar.score', { n: score(), total: s.checks.length }) }}</span>
                }
              </div>
              <p class="muted">{{ i18n.t('toeic.grammar.checksLead') }}</p>
              <ol class="tx-gr-checks">
                @for (c of s.checks; track $index; let qi = $index) {
                  @let chosen = picks()[qi];
                  @let g = gapped(c.sentence);
                  <li [attr.data-state]="chosen === undefined ? null : chosen === c.answer ? 'right' : 'wrong'">
                    <p class="tx-gr-sentence" lang="en" [id]="'tx-gr-q' + qi">{{ g.before }}<span class="tx-gr-gap">@if (chosen !== undefined) { {{ c.options[c.answer] }} } @else { <span class="sr-only">{{ i18n.t('toeic.grammar.blank') }}</span> }</span>{{ g.after }}</p>
                    <div class="tx-gr-options" role="group" [attr.aria-labelledby]="'tx-gr-q' + qi">
                      @for (o of c.options; track $index; let oi = $index) {
                        <button type="button" lang="en" [disabled]="chosen !== undefined" (click)="pick(qi, oi)"
                                [class.right]="chosen !== undefined && oi === c.answer" [class.wrong]="chosen === oi && oi !== c.answer">
                          <b aria-hidden="true">{{ letter(oi) }}</b> {{ o }}
                        </button>
                      }
                    </div>
                    @if (chosen !== undefined) {
                      <p class="tx-gr-why" role="status">
                        <strong>{{ chosen === c.answer ? i18n.t('toeic.grammar.correct') : i18n.t('toeic.grammar.incorrect', { answer: c.options[c.answer] }) }}</strong>
                        {{ c.why }}
                      </p>
                    }
                  </li>
                }
              </ol>
              @if (answered() === s.checks.length) {
                <button type="button" class="secondary small-btn" (click)="picks.set([])">{{ i18n.t('toeic.grammar.retry') }}</button>
              }
            </section>
          }

          @if (s.skill || lessons().length) {
            <section class="tx-gr-next">
              @if (s.skill) {
                <div class="tx-apply-card" data-mode="practice">
                  <app-icon name="target" [size]="22" />
                  <h3>{{ i18n.t('toeic.grammar.practice') }}</h3>
                  <p>{{ i18n.t('toeic.grammar.practiceText') }}</p>
                  <a class="primary" routerLink="/toeic/pratiquer" [queryParams]="{ ref: 'skill:' + s.skill }">{{ i18n.t('toeic.grammar.practice') }}</a>
                </div>
              }
              @if (lessons().length) {
                <div class="tx-apply-card" data-mode="learn">
                  <app-icon name="book" [size]="22" />
                  <h3>{{ i18n.t('toeic.grammar.lessons') }}</h3>
                  <ul class="tx-gr-links">
                    @for (l of lessons(); track l.id) { <li><a [routerLink]="['/toeic/lecon', l.id]">@if (l.part) { Part {{ l.part }} · }{{ l.title }}</a></li> }
                  </ul>
                </div>
              }
            </section>
          }
        </article>

        <nav class="tx-pager" [attr.aria-label]="i18n.t('toeic.grammar.title')">
          @if (s.previous; as p) {
            <a [routerLink]="['/toeic/grammaire', p.id]"><span class="tx-flip" aria-hidden="true">←</span>
              <span class="tx-gr-pager"><small>{{ i18n.t('toeic.grammar.previous') }}</small>{{ p.title }}</span></a>
          } @else { <span></span> }
          @if (s.next; as n) {
            <a class="end" [routerLink]="['/toeic/grammaire', n.id]">
              <span class="tx-gr-pager"><small>{{ i18n.t('toeic.grammar.next') }}</small>{{ n.title }}</span> <span class="tx-flip" aria-hidden="true">→</span></a>
          }
        </nav>
      } @else if (!error()) {
        <div class="skeleton tx-skel" aria-hidden="true"></div>
      }
    </div>
  `,
})
export class ToeicGrammarSheetPage implements OnInit {
  private api = inject(ToeicService);
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly letter = letter;
  protected readonly gapped = gapped;

  sheet = signal<GrammarSheet | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);
  /** Réponse choisie à chaque question (indice de l'option) ; une seule tentative par question, « Recommencer » efface tout. */
  picks = signal<(number | undefined)[]>([]);

  answered = computed(() => this.picks().filter(p => p !== undefined).length);
  score = computed(() => (this.sheet()?.checks ?? []).filter((c: GrammarCheck, i) => this.picks()[i] === c.answer).length);
  /** Les leçons liées, avec leur titre et leur partie (dans l'ordre du parcours). */
  lessons = computed(() => {
    const ids = this.sheet()?.lessons ?? [];
    return (this.course()?.modules ?? []).flatMap(m => m.chapters.flatMap(c => c.lessons)).filter(l => ids.includes(l.id));
  });

  ngOnInit() {
    this.api.course().then(c => this.course.set(c), () => null);
    this.route.paramMap.subscribe(async p => {
      scrollTop();
      this.sheet.set(null);
      this.error.set(null);
      this.picks.set([]);
      try { this.sheet.set(await this.api.grammarSheet(p.get('id')!)); }
      catch (e) { this.error.set(apiError(e)); }
    });
  }

  pick(question: number, option: number) {
    this.picks.update(all => { const next = [...all]; next[question] = option; return next; });
  }

  paragraphs = (body: string | null | undefined) => (body ?? '').split(/\n{2,}/).filter(x => x.trim());
}
