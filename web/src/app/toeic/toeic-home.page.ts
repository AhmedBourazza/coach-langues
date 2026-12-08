import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { CourseView, LessonSummary, Overview, PlanStep, ToeicService, kindName, levelOf, skillName, startLink, tk, scrollTop } from './toeic';
import { ToeicNavComponent, ToeicScoreComponent } from './toeic-ui';

const KIND_ICON: Record<string, string> = {
  placement: 'question', lesson: 'book', check: 'check', practice: 'target', review: 'repeat', mini: 'clock', mock: 'trophy',
};

/** Une rubrique de l'accueil : où elle mène, ce qu'on y fait, et où l'apprenant en est. */
interface Tile { key: string; path: string; icon: string; title: TextKeyLike; text: TextKeyLike; meta: string | null }
type TextKeyLike = Parameters<I18n['t']>[0];

/**
 * Accueil du TOEIC, volontairement simple : où j'en suis (niveau, objectif, date, estimation), la prochaine chose à
 * faire, puis les cinq rubriques. Les détails (maîtrise, erreurs, historique) sont dans les statistiques.
 */
@Component({
  selector: 'app-toeic-home',
  imports: [RouterLink, IconComponent, ToeicNavComponent, ToeicScoreComponent],
  template: `
    <header class="tx-head page-head">
      <h1>TOEIC <em>L&amp;R</em></h1>
      <p class="page-sub">{{ i18n.t('toeic.home.sub') }}</p>
    </header>
    <app-toeic-nav />
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

    @if (data(); as d) {
      @if (d.resume; as r) {
        <a class="tx-resume" [routerLink]="['/toeic/seance', r.id]">
          <app-icon [name]="icon(r.kind)" />
          <span><strong>{{ i18n.t('toeic.home.resume') }}</strong> {{ i18n.t(kindName(r.kind)) }} · {{ i18n.t('toeic.home.resumeProgress', { done: r.answered, total: r.questions }) }}</span>
          <span class="go">{{ i18n.t('toeic.home.continue') }} →</span>
        </a>
      }

      @if (!d.profile) {
        <section class="card tx-section tx-welcome">
          <h2>{{ i18n.t('toeic.home.welcome') }}</h2>
          <p>{{ i18n.t('toeic.home.welcomeText') }}</p>
          <div class="tx-row-actions">
            <a routerLink="/toeic/niveau" class="primary"><app-icon name="level" [size]="18" /> {{ i18n.t('toeic.home.startLevel') }}</a>
            <a routerLink="/toeic/examen" class="secondary"><app-icon name="info" [size]="18" /> {{ i18n.t('toeic.home.discover') }}</a>
          </div>
        </section>
      } @else {
        <section class="card tx-standing">
          <dl class="tx-facts">
            <div><dt>{{ i18n.t('toeic.home.factLevel') }}</dt><dd>{{ levelText() }}</dd></div>
            <div><dt>{{ i18n.t('toeic.home.factTarget') }}</dt><dd>{{ d.profile.targetScore ?? '—' }}</dd></div>
            <div><dt>{{ i18n.t('toeic.home.factExam') }}</dt>
              <dd>{{ d.profile.daysLeft === null ? i18n.t('toeic.home.noDate') : i18n.plural('toeic.home.daysLeft', d.profile.daysLeft) }}</dd></div>
            <div><dt>{{ i18n.t('toeic.home.estimate') }}</dt><dd>@if (d.estimate) { <app-tx-score [range]="d.estimate" /> } @else { — }</dd></div>
          </dl>
          @if (d.plan[0]; as s) {
            <a class="tx-next-step" [routerLink]="link(s).path" [queryParams]="link(s).query">
              <span class="tx-plan-icon" aria-hidden="true"><app-icon [name]="icon(s.kind)" /></span>
              <span class="tx-plan-text">
                <small class="eyebrow">{{ i18n.t('toeic.home.now') }}</small>
                <strong>{{ stepTitle(s) }}</strong>
                <small class="muted">{{ i18n.t(tk('toeic.reason.' + s.reason)) }} · {{ i18n.t('toeic.minutes', { n: s.minutes }) }}</small>
              </span>
              <span class="go" aria-hidden="true">→</span>
            </a>
          }
          @if (d.estimate) { <p class="tx-disclaimer">{{ i18n.t('toeic.home.estimateNote') }}</p> }
        </section>
      }

      <ul class="tx-tiles">
        @for (tile of tiles(); track tile.key) {
          <li>
            <a [routerLink]="tile.path" class="tx-tile" [attr.data-tile]="tile.key">
              <span class="tx-tile-icon" aria-hidden="true"><app-icon [name]="tile.icon" [size]="22" /></span>
              <strong>{{ i18n.t(tile.title) }}</strong>
              <small class="muted">{{ i18n.t(tile.text) }}</small>
              @if (tile.meta) { <small class="tx-tile-meta">{{ tile.meta }}</small> }
            </a>
          </li>
        }
      </ul>

      @if (d.profile) {
        <p class="tx-more">
          <a routerLink="/toeic/revision" class="tx-more-link" [class.due]="d.reviewsDue > 0">
            <app-icon name="repeat" [size]="16" /> {{ d.reviewsDue ? i18n.plural('toeic.home.reviewsDue', d.reviewsDue) : i18n.t('toeic.home.noReviews') }}
          </a>
          <a routerLink="/toeic/statistiques" class="tx-more-link"><app-icon name="chart" [size]="16" /> {{ i18n.t('toeic.home.statsLink') }}</a>
        </p>
      }
      <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
    } @else if (!error()) {
      <div class="tx-tiles" aria-hidden="true"><div class="card skeleton tx-skel"></div><div class="card skeleton tx-skel"></div></div>
    }
  `,
})
export class ToeicHomePage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);
  protected readonly tk = tk;
  protected readonly kindName = kindName;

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
      const measured = levelOf(Math.round((d.estimate.low + d.estimate.high) / 2));
      return measured ? this.i18n.t('toeic.home.levelMeasured', { level: measured }) : this.i18n.t('toeic.home.levelBelow');
    }
    if (p?.level) return this.i18n.t('toeic.home.levelDeclared', { level: p.level });
    if (p?.knownScore) return this.i18n.t('toeic.home.levelScore', { n: p.knownScore });
    return this.i18n.t('toeic.home.levelUnknown');
  });

  tiles = computed<Tile[]>(() => {
    const d = this.data();
    const mastered = d ? this.i18n.t('toeic.home.lessons', { done: d.lessonsMastered, total: d.lessonsTotal }) : null;
    return [
      { key: 'level', path: '/toeic/niveau', icon: 'level', title: 'toeic.nav.level', text: 'toeic.home.tile.level', meta: d?.profile ? this.levelText() : null },
      { key: 'guide', path: '/toeic/examen', icon: 'info', title: 'toeic.nav.guide', text: 'toeic.home.tile.guide', meta: this.i18n.t('toeic.home.tile.guideMeta') },
      { key: 'practice', path: '/toeic/entrainement', icon: 'cards', title: 'toeic.nav.practice', text: 'toeic.home.tile.practice', meta: this.i18n.t('toeic.home.tile.practiceMeta') },
      { key: 'course', path: '/toeic/parcours', icon: 'book', title: 'toeic.nav.course', text: 'toeic.home.tile.course', meta: mastered },
      { key: 'exams', path: '/toeic/examens', icon: 'trophy', title: 'toeic.nav.exams', text: 'toeic.home.tile.exams', meta: this.i18n.t('toeic.home.tile.examsMeta') },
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

  icon = (kind: string) => KIND_ICON[kind] ?? 'target';
  link = (s: PlanStep) => startLink(s.kind, s.ref);

  stepTitle(s: PlanStep): string {
    if (s.kind === 'lesson' && s.ref) return this.lessons().get(s.ref)?.title ?? this.i18n.t(kindName('lesson'));
    if (s.kind === 'practice' && s.ref?.startsWith('skill:')) return this.i18n.t('toeic.plan.practiceSkill', { skill: this.i18n.t(skillName(s.ref.slice(6))) });
    if (s.kind === 'practice' && s.ref?.startsWith('part:')) return this.i18n.t('toeic.plan.practicePart', { n: s.ref.slice(5) });
    return this.i18n.t(tk('toeic.plan.' + s.kind));
  }
}
