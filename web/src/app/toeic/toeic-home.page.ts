import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { CourseView, Overview, SPACE_PATH, Space, ToeicService, focusLabel, levelOf, modeOf, scrollTop, tk } from './toeic';
import { ToeicIntentArtComponent } from './toeic-art';

interface SpaceCard { key: Space; title: TextKey; text: TextKey; meta: string; hot: boolean }

/**
 * Accueil du TOEIC : quatre espaces et rien d'autre (Profil, Apprendre, Pratiquer, Se tester). Chaque carte dit en
 * une ligne à quoi elle sert et donne un seul repère tiré des vraies données. Une séance commencée se reprend depuis
 * une bande au-dessus des cartes ; au premier passage, la carte Profil est mise en avant (mesurer son niveau).
 */
@Component({
  selector: 'app-toeic-home',
  imports: [RouterLink, IconComponent, ToeicIntentArtComponent],
  template: `
    <div class="tx-page">
      <header class="tx-top tx-home-top">
        <div class="tx-top-text">
          <p class="eyebrow">TOEIC Listening &amp; Reading</p>
          <h1>{{ i18n.t('toeic.home.title') }}</h1>
          <p class="tx-lead">{{ i18n.t('toeic.home.lead') }}</p>
        </div>
      </header>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (data(); as d) {
        @if (d.resume; as r) {
          <a class="tx-resume" [routerLink]="['/toeic/seance', r.id]" [attr.data-mode]="mode(r.kind)">
            <span class="tx-resume-icon" aria-hidden="true"><app-icon name="next" class="tx-flip" [size]="18" /></span>
            <span class="tx-resume-text">
              <span class="eyebrow">{{ i18n.t('toeic.hub.inProgress') }}</span>
              <strong>{{ resumeTitle() }}</strong>
            </span>
            <span class="tx-resume-progress">
              <span class="tx-progress" aria-hidden="true"><i [style.width.%]="(100 * r.answered) / (r.questions || 1)"></i></span>
              <small>{{ i18n.t('toeic.home.resumeProgress', { done: r.answered, total: r.questions }) }}</small>
            </span>
            <span class="tx-resume-go">{{ i18n.t('toeic.home.continue') }}</span>
          </a>
        }

        <h2 class="sr-only">{{ i18n.t('toeic.home.modes') }}</h2>
        <ul class="tx-spaces">
          @for (c of cards(); track c.key) {
            <li>
              <a class="tx-space" [routerLink]="path(c.key)" [attr.data-space]="c.key" [class.hot]="c.hot">
                <app-tx-intent-art [kind]="c.key" />
                <span class="tx-space-body">
                  <span class="tx-space-title">{{ i18n.t(c.title) }}</span>
                  <span class="tx-space-text">{{ i18n.t(c.text) }}</span>
                  <span class="tx-space-meta">{{ c.meta }}</span>
                </span>
                <span class="tx-space-go tx-flip" aria-hidden="true">→</span>
              </a>
            </li>
          }
        </ul>
        <p class="tx-legal">{{ i18n.t('toeic.legal') }}</p>
      } @else if (!error()) {
        <div class="tx-spaces tx-spaces-skel" aria-hidden="true">
          @for (n of [1, 2, 3, 4]; track n) { <div class="skeleton"></div> }
        </div>
      }
    </div>
  `,
})
export class ToeicHomePage implements OnInit {
  private api = inject(ToeicService);
  i18n = inject(I18n);

  data = signal<Overview | null>(null);
  course = signal<CourseView | null>(null);
  error = signal<string | null>(null);

  resumeTitle = computed(() => {
    const r = this.data()?.resume;
    if (!r) return '';
    const mode = this.i18n.t(tk('toeic.mode.' + modeOf(r.kind)));
    let detail: string | null = null;
    if ((r.kind === 'lesson' || r.kind === 'check') && r.ref) {
      detail = this.course()?.modules.flatMap(m => m.chapters.flatMap(c => c.lessons)).find(l => l.id === r.ref)?.title ?? null;
    } else {
      const part = r.ref?.startsWith('part:') ? [Number(r.ref.slice(5))] : [];
      detail = focusLabel(this.i18n, r.kind, r.ref, part);
    }
    return detail ? `${mode} · ${detail}` : mode;
  });

  /** Les quatre espaces, chacun avec un repère vrai (jamais de chiffre inventé). */
  cards = computed<SpaceCard[]>(() => {
    const d = this.data();
    const t = this.i18n;
    const p = d?.profile;
    const measured = d?.estimate ? levelOf(d.estimate.mid) : null;
    const level = d?.estimate ? (measured ?? '<A1') : p?.level ?? (p?.knownScore ? levelOf(p.knownScore) : null);
    const profileMeta = level
      ? t.t('toeic.space.profileMeta', { level, target: p?.targetScore ?? '—' })
      : t.t('toeic.space.profileStart');

    const weakest = (d?.parts ?? []).filter(m => m.percent !== null).sort((a, b) => a.percent! - b.percent!)[0];
    const due = d?.reviewsDue ?? 0;
    const practiceMeta = due > 0 ? t.plural('toeic.home.reviewsDue', due)
      : weakest ? t.t('toeic.hub.weakPart', { n: weakest.key.slice(5) }) : t.t('toeic.hub.sevenParts');

    const lastExam = [...(d?.trend ?? [])].reverse().find(x => x.total !== null);
    const testMeta = lastExam ? t.t('toeic.space.testMeta', { score: lastExam.total!, date: this.day(lastExam.at) }) : t.t('toeic.hub.noExam');

    return [
      { key: 'profile', title: 'toeic.nav.profile', text: 'toeic.space.profileText', meta: profileMeta, hot: !level && !d?.placementDone },
      { key: 'learn', title: 'toeic.nav.course', text: 'toeic.space.learnText', hot: false,
        meta: t.t('toeic.hub.lessonsDone', { done: d?.lessonsMastered ?? 0, total: d?.lessonsTotal ?? 0 }) },
      { key: 'practice', title: 'toeic.nav.practice', text: 'toeic.space.practiceText', meta: practiceMeta, hot: false },
      { key: 'test', title: 'toeic.nav.exams', text: 'toeic.space.testText', meta: testMeta, hot: false },
    ];
  });

  async ngOnInit() {
    scrollTop();
    try {
      const [overview, course] = await Promise.all([this.api.overview(), this.api.course().catch(() => null)]);
      this.course.set(course);
      this.data.set(overview);
    } catch (e) {
      this.error.set(apiError(e));
    }
  }

  path = (s: Space) => SPACE_PATH[s];
  mode = modeOf;
  day = (iso: string) => new Date(iso).toLocaleDateString(this.i18n.lang(), { day: 'numeric', month: 'short' });
}
