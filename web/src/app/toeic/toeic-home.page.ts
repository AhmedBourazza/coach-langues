import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import {
  CourseView, LessonSummary, Overview, PlanStep, SKILLS, ToeicService, kindName, levelOf, modeOf, partName, skillName, startLink, tk, scrollTop,
} from './toeic';
import { ToeicIntentArtComponent } from './toeic-art';

/** Échelle du TOEIC L&R : de 10 à 990. Position en % sur la jauge. */
const onScale = (score: number) => Math.max(0, Math.min(100, ((score - 10) / 980) * 100));

/**
 * Mon parcours TOEIC : où j'en suis (score estimé et objectif sur une jauge), la chose à faire maintenant (la séance
 * en cours, sinon la prochaine étape du plan), les trois façons de travailler (apprendre, pratiquer, se tester), puis
 * l'étape suivante quand une séance attend. Le niveau, les statistiques et le format de l'examen sont des liens
 * discrets : ils aident sans concurrencer les trois intentions. Le module n'a plus d'onglets.
 */
@Component({
  selector: 'app-toeic-home',
  imports: [RouterLink, IconComponent, ToeicIntentArtComponent],
  template: `
    <header class="tx-hub-head page-head">
      <p class="eyebrow">TOEIC Listening &amp; Reading</p>
      <h1>{{ i18n.t('toeic.hub.title') }}</h1>
    </header>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (data(); as d) {
      <div class="tx-hub-top" [class.single]="!d.profile">
      @if (d.profile; as p) {
        <section class="tx-standing" [attr.aria-label]="i18n.t('toeic.hub.standing')">
          <div class="tx-gauge-figures">
            <p><span class="eyebrow">{{ i18n.t('toeic.home.estimate') }}</span>
              <strong>@if (d.estimate; as e) { {{ e.low }}–{{ e.high }} } @else { — }</strong></p>
            <p class="end"><span class="eyebrow">{{ i18n.t('toeic.home.factTarget') }}</span><strong>{{ p.targetScore ?? '—' }}</strong></p>
          </div>
          <div class="tx-rail" role="img" [attr.aria-label]="railLabel()">
            @if (d.estimate; as e) { <i class="tx-rail-range" [style.inset-inline-start.%]="pos(e.low)" [style.width.%]="pos(e.high) - pos(e.low)"></i> }
            @if (p.targetScore) { <i class="tx-rail-target" [style.inset-inline-start.%]="pos(p.targetScore)"></i> }
          </div>
          <p class="tx-standing-line">
            <span>{{ levelText() }}</span>
            <span>{{ p.daysLeft === null ? i18n.t('toeic.hub.noDate') : i18n.plural('toeic.home.daysLeft', p.daysLeft) }}</span>
            <span>{{ i18n.t('toeic.hub.perDay', { n: p.minutesPerDay }) }}</span>
          </p>
          <div class="tx-standing-foot">
            @if (d.estimate) { <p class="tx-disclaimer">{{ i18n.t('toeic.home.estimateNote') }}</p> }
            <a routerLink="/toeic/niveau" class="link">{{ i18n.t('toeic.hub.edit') }}<span class="sr-only"> : {{ i18n.t('toeic.hub.levelLink') }}</span></a>
          </div>
        </section>
      }

      <!-- La chose à faire maintenant : une seule. -->
      @if (d.resume; as r) {
        <section class="tx-focus" [attr.data-mode]="mode(r.kind)" aria-labelledby="tx-focus-title">
          <p class="eyebrow">{{ i18n.t('toeic.hub.inProgress') }}</p>
          <h2 id="tx-focus-title">{{ resumeTitle() }}</h2>
          <div class="tx-focus-progress">
            <span class="tx-progress" aria-hidden="true"><i [style.width.%]="(100 * r.answered) / (r.questions || 1)"></i></span>
            <span>{{ i18n.t('toeic.home.resumeProgress', { done: r.answered, total: r.questions }) }}</span>
          </div>
          <a class="primary" [routerLink]="['/toeic/seance', r.id]">{{ i18n.t('toeic.home.continue') }}</a>
        </section>
      } @else if (!d.profile) {
        <section class="tx-focus" data-mode="assess" aria-labelledby="tx-focus-title">
          <h2 id="tx-focus-title">{{ i18n.t('toeic.home.welcome') }}</h2>
          <p>{{ i18n.t('toeic.home.welcomeText') }}</p>
          <div class="tx-row-actions">
            <a routerLink="/toeic/diagnostic" class="primary">{{ i18n.t('toeic.level.takePlacement') }}</a>
            <a routerLink="/toeic/niveau" [queryParams]="{ declarer: 1 }" class="secondary">{{ i18n.t('toeic.hub.knowLevel') }}</a>
          </div>
        </section>
      } @else if (d.plan[0]; as s) {
        <section class="tx-focus" [attr.data-mode]="mode(s.kind)" aria-labelledby="tx-focus-title">
          <p class="eyebrow">{{ i18n.t('toeic.hub.next') }}</p>
          <h2 id="tx-focus-title">{{ stepTitle(s) }}</h2>
          <p class="tx-focus-meta">@if (stepContext(s); as c) { <span>{{ c }}</span> }<span>{{ i18n.t('toeic.minutes', { n: s.minutes }) }}</span></p>
          @if (s.reason !== 'lesson') { <p class="muted">{{ i18n.t(tk('toeic.reason.' + s.reason)) }}</p> }
          <a class="primary" [routerLink]="link(s).path" [queryParams]="link(s).query">{{ i18n.t('toeic.hub.start') }}</a>
        </section>
      }
      </div>

      <h2 class="sr-only">{{ i18n.t('toeic.home.modes') }}</h2>
      <ul class="tx-intents">
        @for (it of intents(); track it.key) {
          <li>
            <a [routerLink]="it.path" class="tx-intent" [attr.data-mode]="it.mode" [attr.data-intent]="it.key">
              <app-tx-intent-art [kind]="it.key" />
              <span class="tx-intent-title">{{ i18n.t(it.title) }} <span class="go tx-flip" aria-hidden="true">→</span></span>
              <span class="tx-intent-text">{{ i18n.t(it.text) }}</span>
              <span class="tx-intent-meta" [class.due]="it.due">{{ it.meta }}</span>
            </a>
          </li>
        }
      </ul>

      <!-- Quand une séance attend, la prochaine étape du plan vient ensuite (sinon elle est déjà en haut), sans répéter la séance en cours. -->
      @if (d.resume && thenStep(d); as s) {
        <p class="tx-then">
          <span class="eyebrow">{{ i18n.t('toeic.hub.then') }}</span>
          <a [routerLink]="link(s).path" [queryParams]="link(s).query" class="link">{{ stepTitle(s) }}</a>
          <span class="muted">@if (stepContext(s); as c) { {{ c }} · }{{ i18n.t('toeic.minutes', { n: s.minutes }) }}</span>
        </p>
      }

      <nav class="tx-hub-links" [attr.aria-label]="i18n.t('toeic.hub.links')">
        <a routerLink="/toeic/niveau"><app-icon name="level" [size]="16" /> {{ i18n.t('toeic.hub.levelLink') }}</a>
        @if (d.profile) { <a routerLink="/toeic/statistiques"><app-icon name="chart" [size]="16" /> {{ i18n.t('toeic.home.statsLink') }}</a> }
        <a routerLink="/toeic/examen"><app-icon name="info" [size]="16" /> {{ i18n.t('toeic.hub.guideLink') }}</a>
      </nav>
      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    } @else if (!error()) {
      <div class="tx-skel skeleton" aria-hidden="true"></div>
    }
  `,
})
export class ToeicHomePage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;

  data = signal<Overview | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);

  lessons = computed(() => {
    const map = new Map<string, LessonSummary>();
    for (const m of this.course()?.modules ?? []) for (const c of m.chapters) for (const l of c.lessons) map.set(l.id, l);
    return map;
  });

  /** Niveau affiché : mesuré s'il y a une estimation, sinon déclaré (ou ancien score), sinon « à définir ». */
  levelText = computed(() => {
    const d = this.data();
    const p = d?.profile;
    if (d?.estimate) {
      const measured = levelOf(d.estimate.mid);
      return measured ? this.i18n.t('toeic.home.levelMeasured', { level: measured }) : this.i18n.t('toeic.home.levelBelow');
    }
    if (p?.level) return this.i18n.t('toeic.home.levelDeclared', { level: p.level });
    if (p?.knownScore) return this.i18n.t('toeic.home.levelScore', { n: p.knownScore });
    return this.i18n.t('toeic.home.levelUnknown');
  });

  railLabel = computed(() => {
    const d = this.data();
    const target = d?.profile?.targetScore ?? '—';
    return d?.estimate
      ? this.i18n.t('toeic.hub.rail', { low: d.estimate.low, high: d.estimate.high, target })
      : this.i18n.t('toeic.hub.railEmpty', { target });
  });

  /** La séance en cours : son mode et ce sur quoi elle porte (partie, notion, leçon). */
  resumeTitle = computed(() => {
    const r = this.data()?.resume;
    if (!r) return '';
    const mode = this.i18n.t(tk('toeic.mode.' + modeOf(r.kind)));
    let detail: string | null = null;
    if (r.ref?.startsWith('part:')) detail = `Part ${r.ref.slice(5)} · ${this.i18n.t(partName(Number(r.ref.slice(5))))}`;
    else if (r.ref?.startsWith('skill:')) detail = this.i18n.t(skillName(r.ref.slice(6)));
    else if ((r.kind === 'lesson' || r.kind === 'check') && r.ref) detail = this.lessons().get(r.ref)?.title ?? null;
    else if (r.kind === 'mini' || r.kind === 'placement') detail = this.i18n.t(kindName(r.kind));
    return detail ? `${mode} · ${detail}` : mode;
  });

  /** Les trois intentions, chacune avec une ligne tirée des vraies données (rien d'inventé). */
  intents = computed(() => {
    const d = this.data();
    const t = this.i18n;
    const weakest = (d?.parts ?? []).filter(p => p.percent !== null).sort((a, b) => a.percent! - b.percent!)[0];
    const lastExam = [...(d?.trend ?? [])].reverse().find(p => p.kind === 'mock' || p.kind === 'mini');
    const due = d?.reviewsDue ?? 0;
    return [
      { key: 'learn' as const, mode: 'learn', path: '/toeic/parcours', title: tk('toeic.nav.course'), text: tk('toeic.home.tile.course'), due: false,
        meta: t.t('toeic.hub.lessonsDone', { done: d?.lessonsMastered ?? 0, total: d?.lessonsTotal ?? 0 }) },
      { key: 'practice' as const, mode: 'practice', path: '/toeic/entrainement', title: tk('toeic.nav.practice'), text: tk('toeic.home.tile.practice'), due: due > 0,
        meta: due > 0 ? t.plural('toeic.home.reviewsDue', due)
          : weakest ? t.t('toeic.hub.weakPart', { n: weakest.key.slice(5) }) : t.t('toeic.hub.sevenParts') },
      { key: 'test' as const, mode: 'mock', path: '/toeic/examens', title: tk('toeic.nav.exams'), text: tk('toeic.home.tile.exams'), due: false,
        meta: lastExam ? t.t('toeic.hub.lastExam', { kind: t.t(kindName(lastExam.kind)), date: this.day(lastExam.at) }) : t.t('toeic.hub.noExam') },
    ];
  });

  async ngOnInit() {
    scrollTop();
    try {
      const [overview, course] = await Promise.all([this.api.overview(), this.api.course().catch(() => null)]);
      this.data.set(overview);
      this.course.set(course);
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  pos = onScale;
  mode = (kind: PlanStep['kind']) => modeOf(kind);
  link = (s: PlanStep) => startLink(s.kind, s.ref);
  day = (iso: string) => new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' });

  /** Où porte une étape : la section et la ou les parties (« Listening · Part 2 »), quand on le sait. */
  stepContext(s: PlanStep): string | null {
    let parts: number[] = [];
    if (s.ref?.startsWith('part:')) parts = [Number(s.ref.slice(5))];
    else if (s.ref?.startsWith('skill:')) parts = SKILLS.find(k => k.code === s.ref!.slice(6))?.parts ?? [];
    else if ((s.kind === 'lesson' || s.kind === 'check') && s.ref) {
      const part = this.lessons().get(s.ref)?.part;
      if (part) parts = [part];
    }
    if (!parts.length) return null;
    const section = parts[0] >= 5 ? 'Reading' : 'Listening';
    return parts.length === 1 ? `${section} · Part ${parts[0]}` : `${section} · Parts ${parts.join('–')}`;
  }

  /** Première étape du plan qui n'est pas la séance déjà en cours. */
  thenStep(d: Overview): PlanStep | null {
    return d.plan.find(s => !(d.resume && s.kind === d.resume.kind && (s.ref ?? null) === (d.resume.ref ?? null))) ?? null;
  }

  stepTitle(s: PlanStep): string {
    if (s.kind === 'lesson' && s.ref) return this.lessons().get(s.ref)?.title ?? this.i18n.t(kindName('lesson'));
    if (s.kind === 'practice' && s.ref?.startsWith('skill:')) return this.i18n.t('toeic.plan.practiceSkill', { skill: this.i18n.t(skillName(s.ref.slice(6))) });
    if (s.kind === 'practice' && s.ref?.startsWith('part:')) return this.i18n.t('toeic.plan.practicePart', { n: s.ref.slice(5) });
    return this.i18n.t(tk('toeic.plan.' + s.kind));
  }
}
