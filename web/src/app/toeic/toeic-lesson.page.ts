import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { ToeicItemComponent } from './toeic-item.component';
import { CourseView, GrammarSheetSummary, LessonBlock, LessonView, SessionKind, ToeicService, partName, scrollTop, skillName, tk } from './toeic';
import { ToeicTopComponent } from './toeic-ui';

/** Les cinq étapes d'une leçon, dans l'ordre. Une étape sans contenu (pas d'exemple…) est sautée. */
export type LessonStep = 'understand' | 'method' | 'strategies' | 'example' | 'apply';
export const LESSON_STEPS: LessonStep[] = ['understand', 'method', 'strategies', 'example', 'apply'];
/** Anciennes ancres (« #check » depuis un bilan) vers les étapes actuelles. */
const FRAGMENT: Record<string, LessonStep> = { strategy: 'method', practice: 'apply', check: 'apply' };

/** Contenus d'une étape : texte → comprendre, stratégie → méthode, pièges et vocabulaire → stratégies, exemple. */
export function blocksOf(blocks: LessonBlock[], step: LessonStep): LessonBlock[] {
  switch (step) {
    case 'understand': return blocks.filter(b => b.type === 'text');
    case 'method': return blocks.filter(b => b.type === 'strategy');
    case 'strategies': return blocks.filter(b => b.type === 'traps' || b.type === 'glossary');
    case 'example': return blocks.filter(b => b.type === 'example' && b.example);
    default: return [];
  }
}

/**
 * Une leçon, une étape à la fois : Comprendre, Méthode, Stratégies (astuces et pièges), Exemple guidé (seul endroit
 * où la transcription est montrée avant de répondre), puis Application : s'exercer (correction immédiate) et vérifier
 * ses acquis (correction à la fin, 80 % pour maîtriser la leçon). On avance avec « Suivant » ou par la frise d'étapes.
 */
@Component({
  selector: 'app-toeic-lesson',
  imports: [RouterLink, IconComponent, ToeicItemComponent, ToeicTopComponent],
  template: `
    <div class="tx-page tx-page-narrow">
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (lesson(); as l) {
        <app-tx-top space="learn" [back]="backPath()" [backLabel]="backLabel()" [eyebrow]="eyebrow()" [heading]="l.title">
          <p class="tx-objective"><strong>{{ i18n.t('toeic.lesson.objective') }}</strong> {{ l.objective }}</p>
          <p class="tx-top-facts">
            <span>{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</span>
            <span class="tx-status" [attr.data-status]="l.status">{{ i18n.t(tk('toeic.status.' + l.status)) }}</span>
            @if (l.bestCheck !== null) { <span>{{ i18n.t('toeic.lesson.best', { n: l.bestCheck }) }}</span> }
          </p>
        </app-tx-top>

        <ol class="tx-steps-bar" [attr.aria-label]="i18n.t('toeic.lesson.steps')">
          @for (s of steps(); track s; let i = $index) {
            <li [class.current]="s === step()" [class.seen]="seen().has(s) && s !== step()">
              <button type="button" (click)="goTo(s)" [attr.aria-current]="s === step() ? 'step' : null">
                <b aria-hidden="true">@if (seen().has(s) && s !== step()) { <app-icon name="check" [size]="12" /> } @else { {{ i + 1 }} }</b>
                <span>{{ i18n.t(tk('toeic.lesson.step.' + s)) }}</span>
              </button>
            </li>
          }
        </ol>

        <section class="tx-step-panel" [attr.aria-labelledby]="'tx-step-' + step()" tabindex="-1" id="tx-step-panel">
          <h2 [id]="'tx-step-' + step()" class="tx-step-title">
            <span class="eyebrow">{{ i18n.t('toeic.lesson.stepOf', { n: index() + 1, total: steps().length }) }}</span>
            {{ i18n.t(tk('toeic.lesson.stepTitle.' + step())) }}
          </h2>

          @switch (step()) {
            @case ('apply') {
              <div class="tx-apply">
                <div class="tx-apply-card" data-mode="practice">
                  <app-icon name="target" [size]="22" />
                  <h3>{{ i18n.t('toeic.lesson.step.practice') }}</h3>
                  <p>{{ i18n.t('toeic.lesson.practiceText', { n: l.practiceCount }) }}</p>
                  <button type="button" class="primary" (click)="start('lesson')" [disabled]="busy()">{{ i18n.t('toeic.lesson.practiceGo') }}</button>
                </div>
                <div class="tx-apply-card" data-mode="assess">
                  <app-icon name="question" [size]="22" />
                  <h3>{{ i18n.t('toeic.lesson.step.check') }}</h3>
                  <p>{{ i18n.t(l.timed ? 'toeic.lesson.checkTextTimed' : 'toeic.lesson.checkText', { n: l.checkCount }) }}</p>
                  <button type="button" class="secondary" (click)="start('check')" [disabled]="busy()">{{ i18n.t('toeic.lesson.checkGo') }}</button>
                </div>
              </div>
              @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
            }
            @default {
              @for (b of current(); track $index) {
                @switch (b.type) {
                  @case ('text') {
                    @if (b.title) { <h3>{{ b.title }}</h3> }
                    @for (para of paragraphs(b.body); track $index) { <p>{{ para }}</p> }
                  }
                  @case ('strategy') {
                    @if (b.title) { <h3>{{ b.title }}</h3> }
                    <ol class="tx-method">@for (p of b.points; track $index) { <li>{{ p }}</li> }</ol>
                  }
                  @case ('traps') {
                    <div class="tx-traps"><h3>{{ b.title }}</h3><ul>@for (p of b.points; track $index) { <li>{{ p }}</li> }</ul></div>
                  }
                  @case ('glossary') {
                    <h3>{{ b.title }}</h3>
                    <dl class="tx-glossary">@for (p of b.points; track $index) { <div><dt lang="en">{{ term(p)[0] }}</dt><dd>{{ term(p)[1] }}</dd></div> }</dl>
                  }
                  @case ('example') {
                    <p class="tx-callout">{{ i18n.t(b.example!.part >= 5 ? 'toeic.lesson.exampleNoteReading' : 'toeic.lesson.exampleNote') }}</p>
                    <app-toeic-item [item]="b.example!" reveal="all" [interactive]="false" [guided]="true" audio="free" />
                  }
                }
              }
              @if (step() === 'understand' && l.skills.length) {
                <p class="tx-chips tx-skills-line"><span class="muted small">{{ i18n.t('toeic.learn.skills') }} :</span>
                  @for (s of l.skills; track s) { <span class="tx-skill-chip">{{ i18n.t(skillName(s)) }}</span> }</p>
              }
              @if (step() === 'understand' && sheets().length) {
                <div class="tx-gr-related">
                  <h3>{{ i18n.t('toeic.grammar.related') }}</h3>
                  <p>{{ i18n.t('toeic.grammar.relatedText') }}</p>
                  <ul class="tx-gr-related-list">
                    @for (g of sheets(); track g.id) { <li><a [routerLink]="['/toeic/grammaire', g.id]"><app-icon name="book" [size]="14" /> {{ g.title }}</a></li> }
                  </ul>
                </div>
              }
            }
          }
        </section>

        <nav class="tx-step-nav" [attr.aria-label]="i18n.t('toeic.lesson.steps')">
          @if (index() > 0) {
            <button type="button" class="secondary" (click)="move(-1)"><app-icon class="tx-flip" name="back" [size]="16" /> {{ i18n.t('toeic.session.previous') }}</button>
          } @else { <span></span> }
          @if (next(); as n) {
            <button type="button" class="primary" (click)="move(1)">{{ i18n.t('toeic.lesson.nextStep', { step: i18n.t(tk('toeic.lesson.step.' + n)) }) }} <app-icon class="tx-flip" name="next" [size]="16" /></button>
          } @else if (l.next) {
            <a [routerLink]="['/toeic/lecon', l.next]" class="secondary">{{ i18n.t('toeic.lesson.next') }} <app-icon class="tx-flip" name="next" [size]="16" /></a>
          }
        </nav>
      } @else if (!error()) { <div class="skeleton tx-skel" aria-hidden="true"></div> }
    </div>
  `,
})
export class ToeicLessonPage implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly skillName = skillName;

  lesson = signal<LessonView | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);
  startError = signal<string | null>(null);
  busy = signal(false);
  step = signal<LessonStep>('understand');
  seen = signal(new Set<LessonStep>());

  steps = computed(() => LESSON_STEPS.filter(s => s === 'apply' || blocksOf(this.lesson()?.blocks ?? [], s).length));
  index = computed(() => this.steps().indexOf(this.step()));
  next = computed(() => this.steps()[this.index() + 1] ?? null);
  current = computed(() => blocksOf(this.lesson()?.blocks ?? [], this.step()));
  /** Les fiches de grammaire qui détaillent les règles de la leçon. */
  grammar = signal<GrammarSheetSummary[]>([]);
  sheets = computed(() => this.grammar().filter(g => g.lessons.includes(this.lesson()?.id ?? '')));

  /** La leçon dans le parcours : son module (stratégie générale ou partie) et sa place parmi les leçons de sa partie. */
  private place = computed(() => {
    const l = this.lesson();
    for (const m of this.course()?.modules ?? []) {
      const all = m.chapters.flatMap(c => c.lessons);
      const i = all.findIndex(x => x.id === l?.id);
      if (i >= 0) {
        const siblings = all.filter(x => x.part === l!.part);
        return { strategy: m.id === 'strategy', n: siblings.findIndex(x => x.id === l!.id) + 1, total: siblings.length };
      }
    }
    return null;
  });
  backPath = computed(() => {
    const l = this.lesson();
    return !l?.part || this.place()?.strategy ? '/toeic/apprendre' : `/toeic/apprendre/${l.part}`;
  });
  backLabel = computed(() => {
    const l = this.lesson();
    return !l?.part || this.place()?.strategy ? this.i18n.t('toeic.nav.course') : `Part ${l.part} · ${this.i18n.t(partName(l.part))}`;
  });
  eyebrow = computed(() => {
    const p = this.place();
    if (!p || p.strategy) return this.i18n.t('toeic.learn.general');
    return `Part ${this.lesson()!.part} · ${this.i18n.t('toeic.learn.lessonOf', { n: p.n, total: p.total })}`;
  });

  ngOnInit() {
    this.api.course().then(c => this.course.set(c), () => null);
    this.api.grammar().then(t => this.grammar.set(t.flatMap(x => x.sheets)), () => null);
    this.route.paramMap.subscribe(async p => {
      scrollTop();
      this.lesson.set(null);
      this.error.set(null);
      this.startError.set(null);
      this.busy.set(false);
      try { this.lesson.set(await this.api.lesson(p.get('id')!)); }
      catch (e) { this.error.set(apiError(e)); return; }
      // Arrivée sur une étape précise (« Vérifier mes acquis » depuis un bilan).
      const f = this.route.snapshot.fragment ?? '';
      const target = (FRAGMENT[f] ?? f) as LessonStep;
      this.step.set(this.steps().includes(target) ? target : this.steps()[0]);
      this.seen.set(new Set());
    });
  }

  goTo(s: LessonStep) {
    this.seen.update(set => new Set(set).add(this.step()));
    this.step.set(s);
    // L'étape affichée reçoit le focus (lecteurs d'écran) et revient en haut de l'écran.
    const smooth = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      const panel = document.getElementById('tx-step-panel');
      panel?.focus({ preventScroll: true });
      globalThis.scrollTo?.({ top: Math.max(0, (panel?.getBoundingClientRect().top ?? 0) + globalThis.scrollY - 140), behavior: smooth ? 'smooth' : 'auto' });
    });
  }

  move(delta: number) {
    const s = this.steps()[this.index() + delta];
    if (s) this.goTo(s);
  }

  paragraphs = (body: string | null) => (body ?? '').split(/\n{2,}/).filter(x => x.trim());
  term = (p: string) => {
    const i = p.indexOf(' = ');
    return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 3)];
  };

  async start(kind: SessionKind) {
    const l = this.lesson();
    if (!l) return;
    this.busy.set(true);
    this.startError.set(null);
    try {
      const attempt = await this.api.start({ kind, ref: l.id });
      this.router.navigate(['/toeic/seance', attempt.id]);
    } catch (e) {
      this.startError.set(apiError(e));
      this.busy.set(false);
    }
  }
}
