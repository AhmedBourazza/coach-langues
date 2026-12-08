import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { AttemptSummary, MockView, PARTS, attemptName, partName, scrollTop, targetedParts } from './toeic';
import { ToeicAnswerSheetArtComponent } from './toeic-art';
import { ToeicStarter } from './toeic-starter';
import { ToeicTopComponent } from './toeic-ui';

export type TestType = 'mock' | 'targeted' | 'mini';

/** Questions par partie d'un test ciblé (comme l'API : nombre d'ensembles × questions par ensemble, à peu près). */
const TARGETED_QUESTIONS: Record<number, number> = { 1: 5, 2: 10, 3: 9, 4: 9, 5: 12, 6: 8, 7: 9 };
/** Temps de lecture conseillé par question (secondes), pour annoncer la durée d'un test ciblé. */
const READING_PACE: Record<number, number> = { 5: 20, 6: 30, 7: 60 };
/** Durée approximative d'une question d'écoute, enregistrement et temps de réponse compris (secondes). */
const LISTENING_PACE: Record<number, number> = { 1: 25, 2: 20, 3: 35, 4: 35 };

/** Questions et durée approximatives d'un test ciblé sur ces parties. */
export function targetedSize(parts: number[]): { questions: number; minutes: number } {
  const questions = parts.reduce((n, p) => n + (TARGETED_QUESTIONS[p] ?? 0), 0);
  const seconds = parts.reduce((n, p) => n + (TARGETED_QUESTIONS[p] ?? 0) * (READING_PACE[p] ?? LISTENING_PACE[p] ?? 30), 0);
  return { questions, minutes: Math.max(1, Math.round(seconds / 60)) };
}

/**
 * Se tester : trois façons de se mettre en conditions d'examen, chacune sur son propre écran de lancement.
 * L'examen blanc complet (format officiel), le test ciblé (une ou plusieurs parties, chronométré au rythme de
 * l'examen, correction à la fin, sans estimation de score) et le mini-examen (les 7 parties en format court, avec
 * une estimation). Les derniers résultats sont en bas ; l'historique complet est dans le Profil.
 */
@Component({
  selector: 'app-toeic-test',
  imports: [RouterLink, IconComponent, ToeicTopComponent, ToeicAnswerSheetArtComponent],
  template: `
    <div class="tx-page">
      @switch (type()) {
        @case (null) {
          <app-tx-top space="test" back="/toeic" [backLabel]="i18n.t('toeic.nav.home')" [heading]="i18n.t('toeic.nav.exams')"
                      [lead]="i18n.t('toeic.test.lead')" />
          @if (loadError()) { <p class="error" role="alert">{{ loadError() }}</p> }
          @if (openMock(); as o) {
            <a class="tx-resume" data-mode="mock" [routerLink]="['/toeic/seance', o.open!.id]">
              <span class="tx-resume-icon" aria-hidden="true"><app-icon name="trophy" [size]="18" /></span>
              <span class="tx-resume-text"><span class="eyebrow">{{ i18n.t('toeic.hub.inProgress') }}</span><strong>{{ i18n.t('toeic.kind.mock') }} · {{ i18n.t('toeic.exams.mock', { n: subjectNumber(o.id) }) }}</strong></span>
              <span class="tx-resume-go">{{ i18n.t('toeic.exams.resume', { done: o.open!.answered, total: o.open!.questions }) }}</span>
            </a>
          }
          <ul class="tx-choices">
            @for (c of choices; track c.type) {
              <li>
                <a class="tx-choice" [routerLink]="[]" [queryParams]="{ type: c.type }" [attr.data-test]="c.type">
                  <span class="tx-choice-icon" aria-hidden="true"><app-icon [name]="c.icon" [size]="22" /></span>
                  <span class="tx-choice-body">
                    <span class="eyebrow">{{ i18n.t(c.tag) }}</span>
                    <strong>{{ i18n.t(c.title) }}</strong>
                    <span>{{ i18n.t(c.text) }}</span>
                    <small class="tx-choice-meta">{{ i18n.t(c.meta) }}</small>
                  </span>
                  <span class="tx-space-go tx-flip" aria-hidden="true">→</span>
                </a>
              </li>
            }
          </ul>

          <section class="tx-block" aria-labelledby="tx-results-title">
            <div class="tx-block-head">
              <h2 class="tx-kicker" id="tx-results-title">{{ i18n.t('toeic.exams.results') }}</h2>
              <a routerLink="/toeic/profil" class="link small">{{ i18n.t('toeic.test.allResults') }}</a>
            </div>
            @if (results().length) {
              <ul class="tx-list">
                @for (h of results(); track h.id) {
                  <li><a [routerLink]="['/toeic/resultat', h.id]">
                    <span class="tx-list-main">{{ name(h) }}</span>
                    <small class="muted">{{ day(h.submittedAt) }}</small>
                    <b class="tx-tabular">@if (h.listening !== null && h.reading !== null) { {{ h.listening + h.reading }} } @else { {{ h.correct }}/{{ h.total }} }</b>
                  </a></li>
                }
              </ul>
            } @else { <p class="muted">{{ i18n.t('toeic.exams.noResults') }}</p> }
          </section>
          <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
        }

        <!-- ---------- Examen blanc complet ---------- -->
        @case ('mock') {
          <app-tx-top space="test" back="/toeic/se-tester" [backLabel]="i18n.t('toeic.nav.exams')" [eyebrow]="i18n.t('toeic.exams.official')"
                      [heading]="i18n.t('toeic.kind.mock')" [lead]="i18n.t('toeic.exams.officialMeta', { n: mocks()[0]?.questions ?? 200 })">
            <app-tx-answer-sheet-art art class="tx-top-art" />
          </app-tx-top>
          <section class="tx-setup">
            @if (openMock(); as o) {
              <p>{{ i18n.t('toeic.test.openMock') }}</p>
              <div class="tx-setup-go"><a class="primary" [routerLink]="['/toeic/seance', o.open!.id]">{{ i18n.t('toeic.exams.resume', { done: o.open!.answered, total: o.open!.questions }) }}</a></div>
            } @else {
              @if (mocks().length > 1) {
                <fieldset>
                  <legend>{{ i18n.t('toeic.exams.subject') }}</legend>
                  <div class="tx-chips">
                    @for (m of mocks(); track m.id; let i = $index) {
                      <button type="button" class="chip" [class.selected]="selected() === m.id" [attr.aria-pressed]="selected() === m.id" (click)="selected.set(m.id)">
                        {{ i18n.t('toeic.exams.mock', { n: i + 1 }) }} <small class="muted">· {{ m.last ? i18n.t('toeic.exams.done', { date: day(m.last.submittedAt) }) : i18n.t('toeic.exams.new') }}</small>
                      </button>
                    }
                  </div>
                </fieldset>
              }
              <h2 class="tx-kicker">{{ i18n.t('toeic.exams.rules') }}</h2>
              <ul class="tx-rules">
                <li>{{ i18n.t('toeic.exams.rule.listening') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.reading') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.directions') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.answerAll') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.resume') }}</li>
                <li>{{ i18n.t('toeic.exams.rule.score') }}</li>
              </ul>
              <p class="muted small">{{ i18n.t('toeic.session.headphones') }}</p>
              <div class="tx-setup-go">
                @if (selectedMock()?.last; as l) { <a [routerLink]="['/toeic/resultat', l.id]" class="link">{{ i18n.t('toeic.exams.seeResult') }}</a> }
                <button type="button" class="primary" (click)="start({ kind: 'mock', ref: selected() })" [disabled]="busy() || !selected()">
                  <app-icon name="trophy" [size]="18" /> {{ i18n.t('toeic.exams.begin') }}</button>
              </div>
            }
            @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
          </section>
        }

        <!-- ---------- Test ciblé ---------- -->
        @case ('targeted') {
          <app-tx-top space="test" back="/toeic/se-tester" [backLabel]="i18n.t('toeic.nav.exams')" [heading]="i18n.t('toeic.kind.targeted')"
                      [lead]="i18n.t('toeic.test.targetedLead')" />
          <section class="tx-setup">
            <fieldset>
              <legend>{{ i18n.t('toeic.test.whichParts') }}</legend>
              @for (g of groups; track g.section) {
                <div class="tx-part-pick">
                  <button type="button" class="tx-section-toggle" [attr.data-section]="g.section" (click)="toggleSection(g.parts)"
                          [attr.aria-pressed]="allIn(g.parts)">{{ g.label }}</button>
                  <div class="tx-chips">
                    @for (p of g.parts; track p) {
                      <button type="button" class="chip" [class.selected]="parts().includes(p)" [attr.aria-pressed]="parts().includes(p)" (click)="togglePart(p)">
                        Part {{ p }} <small class="muted">{{ i18n.t(partName(p)) }}</small>
                      </button>
                    }
                  </div>
                </div>
              }
            </fieldset>
            @if (hasReading()) {
              <label class="tx-switch">
                <input type="checkbox" role="switch" [checked]="timed()" (change)="timed.set($any($event.target).checked)" />
                <span>{{ i18n.t('toeic.test.timed') }}</span>
              </label>
            }
            <ul class="tx-rules">
              @if (hasListening()) { <li>{{ i18n.t('toeic.session.rule.once') }}</li> }
              <li>{{ i18n.t('toeic.placement.noFeedback') }}</li>
              <li>{{ i18n.t('toeic.test.noEstimate') }}</li>
            </ul>
            <div class="tx-setup-go">
              <p class="tx-setup-summary">
                <strong>{{ parts().length ? partsText() : i18n.t('toeic.test.pickOne') }}</strong>
                @if (parts().length) { <span class="muted">{{ i18n.t('toeic.test.size', { q: size().questions, min: size().minutes }) }}</span> }
              </p>
              <button type="button" class="primary" (click)="startTargeted()" [disabled]="busy() || !parts().length">
                <app-icon name="clock" [size]="18" /> {{ i18n.t('toeic.test.go') }}</button>
            </div>
            @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
          </section>
        }

        <!-- ---------- Mini-examen ---------- -->
        @case ('mini') {
          <app-tx-top space="test" back="/toeic/se-tester" [backLabel]="i18n.t('toeic.nav.exams')" [eyebrow]="i18n.t('toeic.exams.short')"
                      [heading]="i18n.t('toeic.kind.mini')" [lead]="i18n.t('toeic.exams.miniMeta')" />
          <section class="tx-setup">
            <ul class="tx-rules">
              <li>{{ i18n.t('toeic.session.rule.once') }}</li>
              <li>{{ i18n.t('toeic.exams.miniText') }}</li>
              <li>{{ i18n.t('toeic.exams.rule.directions') }}</li>
              <li>{{ i18n.t('toeic.exams.rule.score') }}</li>
            </ul>
            <p class="muted small">{{ i18n.t('toeic.session.headphones') }}</p>
            <div class="tx-setup-go">
              <button type="button" class="primary" (click)="start({ kind: 'mini' })" [disabled]="busy()"><app-icon name="clock" [size]="18" /> {{ i18n.t('toeic.exams.miniGo') }}</button>
            </div>
            @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
          </section>
        }
      }
    </div>
  `,
})
export class ToeicTestPage extends ToeicStarter implements OnInit {
  private route = inject(ActivatedRoute);
  i18n = inject(I18n);
  protected readonly partName = partName;
  readonly choices: { type: TestType; icon: string; tag: TextKey; title: TextKey; text: TextKey; meta: TextKey }[] = [
    { type: 'mock', icon: 'trophy', tag: 'toeic.exams.official', title: 'toeic.kind.mock', text: 'toeic.test.mockText', meta: 'toeic.test.mockMeta' },
    { type: 'targeted', icon: 'target', tag: 'toeic.test.targetedTag', title: 'toeic.kind.targeted', text: 'toeic.test.targetedText', meta: 'toeic.test.targetedMeta' },
    { type: 'mini', icon: 'clock', tag: 'toeic.exams.short', title: 'toeic.kind.mini', text: 'toeic.test.miniText', meta: 'toeic.test.miniMeta' },
  ];
  readonly groups = [
    { section: 'listening', label: 'Listening', parts: PARTS.filter(p => p.section === 'listening').map(p => p.part as number) },
    { section: 'reading', label: 'Reading', parts: PARTS.filter(p => p.section === 'reading').map(p => p.part as number) },
  ];

  type = signal<TestType | null>(null);
  mocks = signal<MockView[]>([]);
  history = signal<AttemptSummary[]>([]);
  loadError = signal<string | null>(null);
  selected = signal<string | null>(null);
  parts = signal<number[]>([]);
  timed = signal(true);

  selectedMock = computed(() => this.mocks().find(m => m.id === this.selected()) ?? null);
  /** Un examen blanc commencé se reprend avant d'en commencer un autre. */
  openMock = computed(() => this.mocks().find(m => m.open) ?? null);
  results = computed(() => this.history().filter(h => h.submittedAt && (h.kind === 'mock' || h.kind === 'mini')).slice(0, 3));
  hasReading = computed(() => this.parts().some(p => p >= 5));
  hasListening = computed(() => this.parts().some(p => p <= 4));
  size = computed(() => targetedSize(this.parts()));
  partsText = computed(() => {
    const ps = [...this.parts()].sort((a, b) => a - b);
    return ps.length === 1 ? `Part ${ps[0]} · ${this.i18n.t(partName(ps[0]))}` : `Parts ${ps.join(', ')}`;
  });

  ngOnInit() {
    this.route.queryParamMap.subscribe(q => {
      scrollTop();
      this.startError.set(null);
      // Anciennes adresses : ?mini=1, ?mock=mock-1.
      const type = q.get('type') ?? (q.get('mini') ? 'mini' : q.get('mock') ? 'mock' : null);
      this.type.set(type === 'mock' || type === 'targeted' || type === 'mini' ? type : null);
      if (q.get('parts')) this.parts.set(targetedParts(`parts:${q.get('parts')}`) ?? []);
      if (q.get('mock')) this.selected.set(q.get('mock'));
    });
    Promise.all([this.api.mocks(), this.api.history().catch(() => [] as AttemptSummary[])]).then(([mocks, history]) => {
      this.mocks.set(mocks);
      this.history.set(history);
      // Le sujet proposé : celui de l'adresse, sinon le premier jamais passé, sinon le premier.
      if (!mocks.some(m => m.id === this.selected())) this.selected.set((mocks.find(m => !m.last) ?? mocks[0])?.id ?? null);
    }, e => this.loadError.set(apiError(e)));
  }

  togglePart(p: number) {
    this.parts.update(ps => (ps.includes(p) ? ps.filter(x => x !== p) : [...ps, p].sort((a, b) => a - b)));
  }
  allIn = (parts: number[]) => parts.every(p => this.parts().includes(p));
  toggleSection(parts: number[]) {
    const all = this.allIn(parts);
    this.parts.update(ps => (all ? ps.filter(p => !parts.includes(p)) : [...new Set([...ps, ...parts])].sort((a, b) => a - b)));
  }

  startTargeted() {
    const ps = [...this.parts()].sort((a, b) => a - b);
    if (ps.length) this.start({ kind: 'mini', ref: `parts:${ps.join(',')}`, timed: this.timed() });
  }

  subjectNumber = (id: string) => this.mocks().findIndex(m => m.id === id) + 1;
  name = (h: AttemptSummary) => {
    const n = h.kind === 'mock' ? this.mocks().findIndex(m => m.id === h.ref) + 1 : 0;
    return n > 0 ? `${attemptName(this.i18n, h.kind, h.ref)} · ${this.i18n.t('toeic.exams.mock', { n })}` : attemptName(this.i18n, h.kind, h.ref);
  };
  day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' }) : '');
}
