import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { ToeicItemComponent } from './toeic-item.component';
import {
  AnswerView, CourseView, ResultView, ToeicService, abilityName, answerKey, clock, domainName, focusLabel, kindName, lessonFor, modeOf, partName,
  SKILLS, SPACE_LABEL, SPACE_PATH, percent, skillName, spaceOf, tk, weakest, scrollTop } from './toeic';
import { ToeicBarComponent, ToeicModeComponent, ToeicScoreComponent } from './toeic-ui';

type Filter = 'all' | 'wrong' | 'flagged' | 'blank';
/** Une suggestion du bilan : où elle mène, avec son icône ; « soft » pour une leçon liée à la notion précédente. */
interface NextStep {
  key: string; icon: string; label: string; path: string[]; query?: Record<string, string>; fragment?: string; score?: string; soft?: boolean;
}
const PAGE = 8;

/** Bilan d'une séance : estimation indicative, CECRL, parties, capacités ETS, notions, temps, puis correction détaillée. */
@Component({
  selector: 'app-toeic-result',
  imports: [NgTemplateOutlet, RouterLink, IconComponent, ToeicItemComponent, ToeicModeComponent, ToeicScoreComponent, ToeicBarComponent],
  template: `
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (data(); as d) {
      @let r = d.result;
      <header class="tx-head">
        <a [routerLink]="backPath()" class="tx-crumb"><app-icon class="tx-flip" name="back" [size]="16" /> {{ backLabel() }}</a>
        <app-toeic-mode [mode]="mode()" [detail]="focus()" />
        <h1>{{ i18n.t('toeic.result.title') }}</h1>
        <p class="page-sub">{{ date(d.submittedAt) }}</p>
      </header>
      @if (timeUp()) { <p class="tx-notice" role="status">{{ i18n.t('toeic.result.timeUp') }}</p> }

      <section class="tx-result-hero card">
        <div class="tx-hero-main">
          <p class="eyebrow">{{ i18n.t('toeic.result.correct') }}</p>
          <p class="tx-big">{{ r.correct }}<span class="muted">/{{ r.total }}</span> <span class="tx-pct">{{ pct(r.correct, r.total) }} %</span></p>
          @if (r.unanswered) { <p class="muted small">{{ i18n.t('toeic.result.unanswered', { n: r.unanswered }) }}</p> }
          @if (r.passed !== null) {
            <p class="tx-pass" [class.ok]="r.passed">{{ r.passed ? i18n.t('toeic.result.passed') : i18n.t('toeic.result.notPassed') }}</p>
          }
          @if (r.readingUsedSeconds !== null) { <p class="muted small">{{ i18n.t('toeic.result.readingTime', { time: clock(r.readingUsedSeconds) }) }}</p> }
        </div>
        @if (r.listening?.estimate || r.reading?.estimate) {
          <div class="tx-hero-scores">
            @if (r.listening?.estimate) {
              <div><p class="eyebrow">Listening</p><app-tx-score [range]="r.listening!.estimate" [max]="495" />
                @if (r.listening!.cefr) { <span class="tx-cefr">{{ i18n.t('toeic.result.cefr', { level: r.listening!.cefr }) }}</span> }</div>
            }
            @if (r.reading?.estimate) {
              <div><p class="eyebrow">Reading</p><app-tx-score [range]="r.reading!.estimate" [max]="495" />
                @if (r.reading!.cefr) { <span class="tx-cefr">{{ i18n.t('toeic.result.cefr', { level: r.reading!.cefr }) }}</span> }</div>
            }
            @if (r.estimate) { <div class="tx-total"><p class="eyebrow">{{ i18n.t('toeic.result.total') }}</p><app-tx-score [range]="r.estimate" [max]="990" [big]="true" /></div> }
          </div>
          <div class="tx-disclaimer">
            <p>{{ i18n.t('toeic.result.disclaimer') }}</p>
            <details><summary>{{ i18n.t('toeic.result.why') }}</summary><p>{{ i18n.t('toeic.result.disclaimerMore') }}</p></details>
          </div>
        }
      </section>

      @if (r.diagnosis; as dg) {
        <section class="card tx-section">
          <h2>{{ i18n.t('toeic.result.diagnosis') }}</h2>
          <p>{{ i18n.t('toeic.result.level', { level: dg.level }) }}</p>
          <ul class="tx-rows">
            @for (dm of dg.domains; track dm.domain) {
              <li><span>{{ i18n.t(domainName(dm.domain)) }}</span><app-tx-bar [value]="dm.percent" [label]="i18n.t(domainName(dm.domain))" [weak]="weakDomain(dg.gaps, dm.domain)" /><span class="tx-num-cell">{{ dm.correct }}/{{ dm.total }}</span></li>
            }
          </ul>
          @if (dg.strengths.length) { <p><strong>{{ i18n.t('toeic.result.strengths') }}</strong> {{ names(dg.strengths) }}</p> }
          @if (dg.gaps.length) { <p><strong>{{ i18n.t('toeic.result.gaps') }}</strong> {{ names(dg.gaps) }}</p> }
          @if (dg.readingPace !== null) { <p class="muted">{{ i18n.t(dg.readingPace > 115 ? 'toeic.result.paceSlow' : 'toeic.result.paceOk', { n: dg.readingPace }) }}</p> }
        </section>
      }

      @if (nextSteps(); as steps) {
        @if (steps.length) {
          <section class="tx-section">
            <h2>{{ i18n.t('toeic.result.next') }}</h2>
            <div class="tx-cards">
              @for (n of steps.slice(0, 3); track n.key) { <ng-container [ngTemplateOutlet]="stepLink" [ngTemplateOutletContext]="{ $implicit: n }" /> }
            </div>
            @if (steps.length > 3) {
              <details class="tx-more-steps">
                <summary>{{ i18n.plural('toeic.result.moreNext', steps.length - 3) }}</summary>
                <div class="tx-cards">
                  @for (n of steps.slice(3); track n.key) { <ng-container [ngTemplateOutlet]="stepLink" [ngTemplateOutletContext]="{ $implicit: n }" /> }
                </div>
              </details>
            }
          </section>
        }
      }
      <ng-template #stepLink let-n>
        <a class="tx-card-link" [class.soft]="n.soft" [routerLink]="n.path" [queryParams]="n.query" [fragment]="n.fragment">
          <app-icon [name]="n.icon" /> <span>{{ n.label }}@if (n.score) { <small class="muted"> {{ n.score }}</small> }</span>
        </a>
      </ng-template>

      <details class="tx-section tx-details">
        <summary>{{ i18n.t(r.abilities.length ? 'toeic.result.details' : 'toeic.result.parts') }}</summary>
      <div class="tx-two">
        <section class="card tx-section">
          <h2>{{ i18n.t('toeic.result.parts') }}</h2>
          <ul class="tx-rows">
            @for (p of r.parts; track p.part) {
              <li>
                <span><b>Part {{ p.part }}</b>&ngsp;<small class="muted">{{ i18n.t(partName(p.part)) }}</small></span>
                <app-tx-bar [value]="pct(p.correct, p.total)" [label]="'Part ' + p.part" />
                <span class="tx-num-cell">{{ p.correct }}/{{ p.total }}</span>
                @if (p.targetSeconds && p.averageSeconds !== null) {
                  <small class="tx-pace" [class.slow]="p.averageSeconds > p.targetSeconds * 1.15">{{ i18n.t('toeic.result.pace', { s: p.averageSeconds, t: p.targetSeconds }) }}</small>
                }
              </li>
            }
          </ul>
        </section>
        @if (r.abilities.length) {
          <section class="card tx-section">
            <h2>{{ i18n.t('toeic.result.abilities') }}</h2>
            <ul class="tx-rows">
              @for (ab of r.abilities; track ab.ability) {
                <li><span><b>{{ ab.ability }}</b>&ngsp;<small class="muted">{{ i18n.t(abilityName(ab.ability)) }}</small></span>
                  <app-tx-bar [value]="pct(ab.correct, ab.total)" [label]="ab.ability" /><span class="tx-num-cell">{{ ab.correct }}/{{ ab.total }}</span></li>
              }
            </ul>
            <p class="muted small">{{ i18n.t('toeic.result.abilitiesNote') }}</p>
          </section>
        }
      </div>
      </details>

      <section class="tx-section" id="correction">
        <div class="tx-section-head">
          <h2>{{ i18n.t('toeic.result.correction') }}</h2>
          <div class="tx-filters" role="group" [attr.aria-label]="i18n.t('toeic.result.filter')">
            @for (f of filters; track f) {
              <button type="button" class="chip" [class.selected]="filter() === f" [attr.aria-pressed]="filter() === f" (click)="setFilter(f)">
                {{ i18n.t(tk('toeic.result.filter.' + f)) }} <span class="muted">{{ count(f) }}</span>
              </button>
            }
          </div>
        </div>
        @for (c of shown(); track c.item.id) {
          <app-toeic-item [item]="c.item" [number]="numberOf()[c.item.id]" [answers]="answerMap()" reveal="all" [interactive]="false" [openTranscript]="false" />
        } @empty { <p class="muted">{{ i18n.t('toeic.result.nothing') }}</p> }
        @if (visible() < filtered().length) {
          <p class="tx-center"><button type="button" class="secondary" (click)="visible.set(visible() + PAGE)">{{ i18n.t('toeic.result.more', { n: filtered().length - visible() }) }}</button></p>
        }
      </section>

      <p class="tx-center tx-actions">
        <a [routerLink]="backPath()" class="primary">{{ i18n.t('toeic.result.backTo', { space: backLabel() }) }}</a>
        <a routerLink="/toeic" class="secondary">{{ i18n.t('toeic.result.dashboard') }}</a>
      </p>
    } @else if (!error()) { <p class="muted">{{ i18n.t('toeic.loading') }}</p> }
  `,
})
export class ToeicResultPage implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly clock = clock;
  protected readonly kindName = kindName;
  protected readonly partName = partName;
  protected readonly skillName = skillName;
  protected readonly domainName = domainName;
  protected readonly abilityName = abilityName;
  protected readonly tk = tk;
  protected readonly PAGE = PAGE;
  readonly filters: Filter[] = ['all', 'wrong', 'flagged', 'blank'];

  data = signal<ResultView | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);
  filter = signal<Filter>('all');
  visible = signal(PAGE);
  timeUp = signal(false);

  mode = computed(() => modeOf(this.data()?.kind ?? 'practice'));
  /** L'espace d'où vient la séance : une leçon y revient, le reste à son espace (Pratiquer, Se tester, Profil). */
  backPath = computed(() => {
    const d = this.data();
    if (!d) return '/toeic';
    return (d.kind === 'lesson' || d.kind === 'check') && d.ref ? `/toeic/lecon/${d.ref}` : SPACE_PATH[spaceOf(d.kind)];
  });
  backLabel = computed(() => {
    const d = this.data();
    if (!d) return '';
    if ((d.kind === 'lesson' || d.kind === 'check') && d.ref) return this.i18n.t('toeic.result.lesson');
    return this.i18n.t(tk(SPACE_LABEL[spaceOf(d.kind)]));
  });
  focus = computed(() => {
    const d = this.data();
    return d ? focusLabel(this.i18n, d.kind, d.ref, d.items.map(c => c.item.part)) : null;
  });
  answerMap = computed(() => {
    const map: Record<string, AnswerView> = {};
    for (const c of this.data()?.items ?? []) for (const a of c.answers) map[answerKey(a.itemId, a.question)] = a;
    return map;
  });
  numberOf = computed(() => {
    const out: Record<string, number> = {};
    let n = 1;
    for (const c of this.data()?.items ?? []) { out[c.item.id] = n; n += c.item.questions.length; }
    return out;
  });
  recos = computed(() => (this.data() ? weakest(this.data()!.result) : null));
  nextSteps = computed<NextStep[]>(() => {
    const d = this.data();
    const rc = this.recos();
    if (!d || !rc) return [];
    const r = d.result;
    const t = this.i18n;
    const out: NextStep[] = [];
    if (d.kind === 'check' && r.passed && this.lessonNext())
      out.push({ key: 'next-lesson', icon: 'book', label: t.t('toeic.result.nextLesson'), path: ['/toeic/lecon', this.lessonNext()!] });
    if (d.kind === 'lesson' && d.ref)
      out.push({ key: 'check', icon: 'question', label: t.t('toeic.lesson.checkGo'), path: ['/toeic/lecon', d.ref], fragment: 'check' });
    if (d.kind === 'check' && !r.passed && d.ref)
      out.push({ key: 'redo', icon: 'book', label: t.t('toeic.result.redoLesson'), path: ['/toeic/lecon', d.ref] });
    if (this.wrongCount())
      out.push({ key: 'review', icon: 'repeat', label: t.plural('toeic.result.reviewMissed', this.wrongCount()), path: ['/toeic/pratiquer'], query: { ref: 'review' } });
    for (const sk of rc.skills) {
      out.push({ key: 'skill:' + sk.skill, icon: 'target', label: t.t('toeic.result.practiceSkill', { skill: t.t(skillName(sk.skill)) }),
        score: `${sk.correct}/${sk.total}`, path: ['/toeic/pratiquer'], query: { ref: 'skill:' + sk.skill } });
      const l = this.lessonOf(sk.skill);
      if (l) out.push({ key: 'lesson:' + l.id + ':' + sk.skill, icon: 'book', label: l.title, path: ['/toeic/lecon', l.id], soft: true });
    }
    for (const p of rc.parts)
      out.push({ key: 'part:' + p.part, icon: 'cards', label: t.t('toeic.result.practicePart', { n: p.part }), score: `${p.correct}/${p.total}`,
        path: ['/toeic/pratiquer'], query: { ref: 'part:' + p.part } });
    return out;
  });
  wrongCount = computed(() => this.data()?.items.reduce((n, c) => n + c.answers.filter(a => a.correct === false).length, 0) ?? 0);
  lessonNext = signal<string | null>(null);

  filtered = computed(() => {
    const items = this.data()?.items ?? [];
    switch (this.filter()) {
      case 'wrong': return items.filter(c => c.answers.some(a => a.correct === false && a.choice !== null));
      case 'flagged': return items.filter(c => c.answers.some(a => a.flagged));
      case 'blank': return items.filter(c => c.answers.some(a => a.choice === null));
      default: return items;
    }
  });
  shown = computed(() => this.filtered().slice(0, this.visible()));

  async ngOnInit() {
    scrollTop();
    const id = this.route.snapshot.paramMap.get('id')!;
    this.timeUp.set(this.route.snapshot.queryParamMap.get('temps') === 'fini');
    try {
      const [result, course] = await Promise.all([this.api.result(id), this.api.course().catch(() => null)]);
      this.data.set(result);
      this.course.set(course);
      this.lessonNext.set(course?.next ?? null);
      // Long examen : on ouvre directement sur les erreurs.
      if (result.items.length > 20 && this.count('wrong') > 0) this.filter.set('wrong');
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  count(f: Filter) {
    const items = this.data()?.items ?? [];
    switch (f) {
      case 'wrong': return items.reduce((n, c) => n + c.answers.filter(a => a.correct === false && a.choice !== null).length, 0);
      case 'flagged': return items.reduce((n, c) => n + c.answers.filter(a => a.flagged).length, 0);
      case 'blank': return items.reduce((n, c) => n + c.answers.filter(a => a.choice === null).length, 0);
      default: return items.reduce((n, c) => n + c.item.questions.length, 0);
    }
  }

  setFilter(f: Filter) {
    this.filter.set(f);
    this.visible.set(PAGE);
  }

  lessonOf = (skill: string) => lessonFor(this.course(), skill);
  pct = (c: number, t: number) => percent(c, t);
  /** Points forts et lacunes : des compétences (« qr-wh », « verb »…), dont on affiche le nom. */
  names = (skills: string[]) => skills.map(s => this.i18n.t(skillName(s))).join(', ');
  weakDomain = (gaps: string[], domain: string) => gaps.some(s => SKILLS.find(k => k.code === s)?.domain === domain);
  date = (iso: string) => new Date(iso).toLocaleString(this.i18n.lang(), { dateStyle: 'medium', timeStyle: 'short' });
}
