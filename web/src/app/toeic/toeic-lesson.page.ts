import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { ToeicItemComponent } from './toeic-item.component';
import { LessonBlock, LessonView, SessionKind, ToeicService, partName, skillName, tk, scrollTop } from './toeic';
import { ToeicModeComponent } from './toeic-ui';

/**
 * Une leçon : objectif, Comprendre (format, pièges), Stratégie, Exemple guidé (seul endroit où la transcription est
 * montrée avant de répondre), puis S'exercer (correction immédiate) et Vérifier (correction à la fin, 80 % pour la
 * maîtriser).
 */
@Component({
  selector: 'app-toeic-lesson',
  imports: [NgTemplateOutlet, RouterLink, IconComponent, ToeicItemComponent, ToeicModeComponent],
  template: `
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (lesson(); as l) {
      <header class="tx-head">
        <a routerLink="/toeic/parcours" class="tx-crumb"><app-icon class="tx-flip" name="back" [size]="16" /> {{ i18n.t('toeic.nav.course') }}</a>
        <app-toeic-mode mode="learn" [detail]="l.part ? 'Part ' + l.part + ' · ' + i18n.t(partName(l.part)) : null" />
        <h1>{{ l.title }}</h1>
        <p class="tx-objective"><strong>{{ i18n.t('toeic.lesson.objective') }}</strong> {{ l.objective }}</p>
        <p class="tx-meta muted small">
          <span>{{ i18n.t('toeic.minutes', { n: l.minutes }) }}</span>
          <span class="tx-status" [attr.data-status]="l.status">{{ i18n.t(tk('toeic.status.' + l.status)) }}</span>
          @if (l.bestCheck !== null) { <span>{{ i18n.t('toeic.lesson.best', { n: l.bestCheck }) }}</span> }
          @for (s of l.skills; track s) { <span class="tx-skill-chip">{{ i18n.t(skillName(s)) }}</span> }
        </p>
      </header>

      <ol class="tx-stepper" [attr.aria-label]="i18n.t('toeic.lesson.steps')">
        @for (s of steps; track s; let i = $index) { <li><a [href]="'#' + s" (click)="jump($event, s)"><b>{{ i + 1 }}</b> {{ i18n.t(tk('toeic.lesson.step.' + s)) }}</a></li> }
      </ol>

      <div class="tx-lesson">
        <section id="understand" class="tx-lesson-part">
          @for (b of understand(); track $index) { <ng-container [ngTemplateOutlet]="block" [ngTemplateOutletContext]="{ $implicit: b }" /> }
        </section>
        <section id="strategy" class="tx-lesson-part">
          @for (b of strategy(); track $index) { <ng-container [ngTemplateOutlet]="block" [ngTemplateOutletContext]="{ $implicit: b }" /> }
        </section>
        <section id="example" class="tx-lesson-part">
          @for (b of examples(); track $index) {
            <h2>{{ b.title || i18n.t('toeic.lesson.step.example') }}</h2>
            <p class="muted small">{{ i18n.t(b.example && b.example.part >= 5 ? 'toeic.lesson.exampleNoteReading' : 'toeic.lesson.exampleNote') }}</p>
            @if (b.example) { <app-toeic-item [item]="b.example" reveal="all" [interactive]="false" [guided]="true" audio="free" /> }
          }
        </section>

        <section id="practice" class="tx-lesson-part tx-action-card" data-mode="practice">
          <h2>{{ i18n.t('toeic.lesson.step.practice') }}</h2>
          <p>{{ i18n.t('toeic.lesson.practiceText', { n: l.practiceCount }) }}</p>
          <button type="button" class="primary" (click)="start('lesson')" [disabled]="busy()">{{ i18n.t('toeic.lesson.practiceGo') }}</button>
        </section>
        <section id="check" class="tx-lesson-part tx-action-card" data-mode="assess">
          <h2>{{ i18n.t('toeic.lesson.step.check') }}</h2>
          <p>{{ i18n.t(l.timed ? 'toeic.lesson.checkTextTimed' : 'toeic.lesson.checkText', { n: l.checkCount }) }}</p>
          <button type="button" class="secondary" (click)="start('check')" [disabled]="busy()">{{ i18n.t('toeic.lesson.checkGo') }}</button>
        </section>
        @if (startError()) { <p class="error" role="alert">{{ startError() }}</p> }
        @if (l.next) { <p class="tx-center"><a [routerLink]="['/toeic/lecon', l.next]" class="link">{{ i18n.t('toeic.lesson.next') }} →</a></p> }
      </div>

      <ng-template #block let-b>
        @switch (b.type) {
          @case ('text') {
            <h2>{{ b.title }}</h2>
            @for (para of paragraphs(b.body); track $index) { <p>{{ para }}</p> }
          }
          @case ('strategy') {
            <h2>{{ b.title }}</h2>
            <ol class="tx-points">@for (p of b.points; track $index) { <li>{{ p }}</li> }</ol>
          }
          @case ('traps') {
            <div class="tx-traps"><h2>{{ b.title }}</h2><ul>@for (p of b.points; track $index) { <li>{{ p }}</li> }</ul></div>
          }
          @case ('glossary') {
            <h2>{{ b.title }}</h2>
            <dl class="tx-glossary">@for (p of b.points; track $index) { <div><dt lang="en">{{ term(p)[0] }}</dt><dd>{{ term(p)[1] }}</dd></div> }</dl>
          }
        }
      </ng-template>
    } @else if (!error()) { <p class="muted">{{ i18n.t('toeic.loading') }}</p> }
  `,
})
export class ToeicLessonPage implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  readonly steps = ['understand', 'strategy', 'example', 'practice', 'check'];

  lesson = signal<LessonView | null>(null);
  error = signal<string | null>(null);
  startError = signal<string | null>(null);
  busy = signal(false);

  understand = computed(() => this.blocks().filter(b => b.type === 'text' || b.type === 'traps'));
  strategy = computed(() => this.blocks().filter(b => b.type === 'strategy' || b.type === 'glossary'));
  examples = computed(() => this.blocks().filter(b => b.type === 'example'));
  private blocks = computed<LessonBlock[]>(() => this.lesson()?.blocks ?? []);

  ngOnInit() {
    this.route.paramMap.subscribe(async p => {
      scrollTop();
      this.lesson.set(null);
      this.error.set(null);
      try { this.lesson.set(await this.api.lesson(p.get('id')!)); }
      catch (e) { this.error.set(apiError(e)); return; }
      // Arrivée sur une étape précise (« Vérifier mes acquis » depuis le bilan des exercices).
      const target = this.route.snapshot.fragment;
      if (target && this.steps.includes(target)) setTimeout(() => document.getElementById(target)?.scrollIntoView({ block: 'start' }));
    });
  }

  paragraphs = (body: string | null) => (body ?? '').split(/\n{2,}/).filter(x => x.trim());
  term = (p: string) => {
    const i = p.indexOf(' = ');
    return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 3)];
  };

  jump(e: Event, id: string) {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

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
