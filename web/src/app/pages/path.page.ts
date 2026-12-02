import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { IconComponent, SCENE_ICON } from '../core/icon.component';
import { CefrLevel, apiError } from '../core/models';
import { LearningPath, PathService, UnitSummary } from '../core/path';

/** Parcours guidé : unités par niveau, l'unité en cours mise en avant, les suivantes verrouillées. */
@Component({
  selector: 'app-path',
  imports: [RouterLink, IconComponent],
  template: `
    <div class="pt">
      <header class="pt-head">
        <div>
          <span class="eyebrow">{{ data() ? lang(data()!.language) : '' }}</span>
          <h1>{{ i18n.t('path.title') }}</h1>
        </div>
      </header>

      @if (error()) { <p class="error">{{ error() }}</p> }

      @if (data(); as d) {
        @if (current(); as u) {
          <a class="pt-hero" [routerLink]="['/parcours', u.id]">
            <span class="pt-hero-icon"><app-icon [name]="icon(u)" [size]="30" /></span>
            <span class="pt-hero-text">
              <span class="eyebrow">{{ i18n.t('path.level', { level: u.level }) }} · {{ u.order }}/8</span>
              <strong>{{ title(u) }}</strong>
              <span class="muted">{{ cando(u) }}</span>
              <span class="pt-steps">@for (s of stepsOf(u); track $index) { <i [class.on]="s"></i> }</span>
            </span>
            <span class="primary">{{ started(u) ? i18n.t('path.continue') : i18n.t('path.start') }} →</span>
          </a>
        }

        @for (level of levels; track level) {
          <section class="pt-level">
            <div class="pt-level-head">
              <h2>{{ i18n.t('path.level', { level }) }}</h2>
              <span class="muted small">{{ i18n.t('path.unitsDone', { done: doneCount(level), total: unitsOf(level).length }) }}</span>
              <span class="pt-level-bar"><span [style.width.%]="doneCount(level) / unitsOf(level).length * 100"></span></span>
            </div>
            <ol class="pt-list">
              @for (u of unitsOf(level); track u.id) {
                <li class="pt-item" [class]="'pt-item ' + u.status">
                  <span class="pt-node" aria-hidden="true">
                    @if (u.status === 'done') { <app-icon name="check" [size]="20" /> }
                    @else if (u.status === 'locked') { <app-icon name="lock" [size]="18" /> }
                    @else { <app-icon [name]="icon(u)" [size]="20" /> }
                  </span>
                  @if (u.status === 'locked') {
                    <div class="pt-card" [title]="i18n.t('path.locked')">
                      <strong>{{ title(u) }}</strong>
                      <span class="muted small">{{ cando(u) }}</span>
                    </div>
                  } @else {
                    <a class="pt-card" [routerLink]="['/parcours', u.id]">
                      <strong>{{ title(u) }}</strong>
                      <span class="muted small">{{ cando(u) }}</span>
                      <span class="pt-steps small">@for (s of stepsOf(u); track $index) { <i [class.on]="s"></i> }</span>
                    </a>
                  }
                </li>
              }
            </ol>
          </section>
        }

        <a class="pt-free" routerLink="/scenes">
          <app-icon name="route" [size]="24" />
          <span><strong>{{ i18n.t('path.freePractice') }}</strong><span class="muted small">{{ i18n.t('path.freeSub') }}</span></span>
          <span aria-hidden="true">→</span>
        </a>
      } @else if (!error()) {
        <div aria-busy="true">
          <div class="skeleton" style="height:130px;border-radius:16px;margin-bottom:24px"></div>
          @for (i of [1, 2, 3, 4, 5]; track i) { <div class="skeleton" style="height:68px;border-radius:12px;margin:12px 0 12px 56px"></div> }
        </div>
      }
    </div>
  `,
})
export class PathPage implements OnInit {
  private service = inject(PathService);
  i18n = inject(I18n);
  data = signal<LearningPath | null>(null);
  error = signal<string | null>(null);
  levels: CefrLevel[] = ['A1', 'A2'];

  current = computed(() => {
    const d = this.data();
    return d?.units.find(u => u.id === d.currentUnitId) ?? null;
  });

  async ngOnInit() {
    try { this.data.set(await this.service.path()); }
    catch (e) { this.error.set(apiError(e, this.i18n.t('path.loadError'))); }
  }

  unitsOf = (level: CefrLevel) => this.data()?.units.filter(u => u.level === level) ?? [];
  doneCount = (level: CefrLevel) => this.unitsOf(level).filter(u => u.status === 'done').length;
  title = (u: UnitSummary) => this.i18n.t(`unitx.${u.slug}.title` as TextKey);
  cando = (u: UnitSummary) => this.i18n.t(`unitx.${u.slug}.cando` as TextKey);
  icon = (u: UnitSummary) => SCENE_ICON[u.scenarioSlug] ?? 'route';
  lang = (code: string) => this.i18n.t(`language.${code}` as TextKey);
  started = (u: UnitSummary) => this.stepsOf(u).some(s => s);
  /** Les 5 étapes : découvrir, s'exercer, scène, réviser (= découvrir fait), valider. */
  stepsOf = (u: UnitSummary) => [u.steps.lesson, u.steps.practice !== null, u.steps.scene, u.steps.lesson, u.status === 'done'];
}
