import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { ToeicItemComponent } from './toeic-item.component';
import {
  AnswerView, CourseView, ResultView, ToeicService, abilityName, answerKey, clock, domainName, kindName, lessonFor, modeOf, partName,
  SKILLS, percent, skillName, tk, weakest, scrollTop } from './toeic';
import { ToeicBarComponent, ToeicModeComponent, ToeicScoreComponent } from './toeic-ui';

type Filter = 'all' | 'wrong' | 'flagged' | 'blank';
const PAGE = 8;

/** Bilan d'une séance : estimation indicative, CECRL, parties, capacités ETS, notions, temps, puis correction détaillée. */
@Component({
  selector: 'app-toeic-result',
  imports: [RouterLink, IconComponent, ToeicItemComponent, ToeicModeComponent, ToeicScoreComponent, ToeicBarComponent],
  template: `
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (data(); as d) {
      @let r = d.result;
      <header class="tx-head">
        <app-toeic-mode [mode]="mode()" [detail]="i18n.t(kindName(d.kind))" />
        <h1>{{ i18n.t('toeic.result.title') }}</h1>
        <p class="page-sub">{{ i18n.t(kindName(d.kind)) }} · {{ date(d.submittedAt) }}</p>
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
          <p class="tx-disclaimer">{{ i18n.t('toeic.result.disclaimer') }}</p>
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
          <a routerLink="/toeic" class="primary">{{ i18n.t('toeic.result.seePlan') }}</a>
        </section>
      }

      @if (recos(); as rc) {
        @if (rc.parts.length || rc.skills.length || wrongCount() || (d.kind === 'lesson' && d.ref)) {
          <section class="tx-section">
            <h2>{{ i18n.t('toeic.result.next') }}</h2>
            <div class="tx-cards">
              @if (d.kind === 'check' && r.passed && lessonNext()) {
                <a class="tx-card-link" [routerLink]="['/toeic/lecon', lessonNext()]"><app-icon name="book" /> <span>{{ i18n.t('toeic.result.nextLesson') }}</span></a>
              }
              @if (d.kind === 'lesson' && d.ref) {
                <a class="tx-card-link" [routerLink]="['/toeic/lecon', d.ref]" fragment="check"><app-icon name="question" /> <span>{{ i18n.t('toeic.lesson.checkGo') }}</span></a>
              }
              @if (d.kind === 'check' && !r.passed && d.ref) {
                <a class="tx-card-link" [routerLink]="['/toeic/lecon', d.ref]"><app-icon name="book" /> <span>{{ i18n.t('toeic.result.redoLesson') }}</span></a>
              }
              @if (wrongCount()) {
                <a class="tx-card-link" routerLink="/toeic/revision"><app-icon name="repeat" /> <span>{{ i18n.plural('toeic.result.reviewMissed', wrongCount()) }}</span></a>
              }
              @for (s of rc.skills; track s.skill) {
                <a class="tx-card-link" routerLink="/toeic/entrainement" [queryParams]="{ ref: 'skill:' + s.skill }">
                  <app-icon name="target" /> <span>{{ i18n.t('toeic.result.practiceSkill', { skill: i18n.t(skillName(s.skill)) }) }} <small class="muted">{{ s.correct }}/{{ s.total }}</small></span>
                </a>
                @if (lessonOf(s.skill); as l) {
                  <a class="tx-card-link soft" [routerLink]="['/toeic/lecon', l.id]"><app-icon name="book" /> <span>{{ l.title }}</span></a>
                }
              }
              @for (p of rc.parts; track p.part) {
                <a class="tx-card-link" routerLink="/toeic/entrainement" [queryParams]="{ ref: 'part:' + p.part }">
                  <app-icon name="cards" /> <span>{{ i18n.t('toeic.result.practicePart', { n: p.part }) }} <small class="muted">{{ p.correct }}/{{ p.total }}</small></span>
                </a>
              }
            </div>
          </section>
        }
      }

      <div class="tx-two">
        <section class="card tx-section">
          <h2>{{ i18n.t('toeic.result.parts') }}</h2>
          <ul class="tx-rows">
            @for (p of r.parts; track p.part) {
              <li>
                <span><b>Part {{ p.part }}</b> <small class="muted">{{ i18n.t(partName(p.part)) }}</small></span>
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
                <li><span><b>{{ ab.ability }}</b> <small class="muted">{{ i18n.t(abilityName(ab.ability)) }}</small></span>
                  <app-tx-bar [value]="pct(ab.correct, ab.total)" [label]="ab.ability" /><span class="tx-num-cell">{{ ab.correct }}/{{ ab.total }}</span></li>
              }
            </ul>
            <p class="muted small">{{ i18n.t('toeic.result.abilitiesNote') }}</p>
          </section>
        }
      </div>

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
        <a routerLink="/toeic" class="primary">{{ i18n.t('toeic.result.dashboard') }}</a>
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
