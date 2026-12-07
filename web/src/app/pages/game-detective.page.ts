import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DetectiveRound, FinishResult, GamesService, Token, tokenize } from '../core/games';
import { I18n } from '../core/i18n';
import { IconComponent } from '../core/icon.component';
import { apiError } from '../core/models';
import { GameEndComponent } from './game-end.component';
import { GameIntroComponent } from './game-intro.component';

/**
 * Détective des fautes : une enquête en 3 ou 4 dossiers. Chaque dossier est une pièce écrite (message, avis, e-mail)
 * qui cache 2 ou 3 fautes. On touche les mots suspects : une faute trouvée est entourée au stylo rouge, la correction
 * écrite au-dessus, et rejoint les pièces à conviction avec son explication. Accuser un mot correct est une fausse
 * piste (et coûte des points).
 */
@Component({
  selector: 'app-game-detective',
  imports: [RouterLink, IconComponent, GameEndComponent, GameIntroComponent],
  styles: [`
    :host { display: block; max-width: 1000px; margin: 0 auto; }
    .dt-tabs { display: flex; gap: 4px; padding-inline-start: 14px; overflow-x: auto; }
    .dt-tab { padding: 8px 16px 10px; border-radius: 12px 12px 0 0; background: color-mix(in srgb, var(--g1) 18%, var(--paper-3)); font-family: var(--mono);
      font-size: .78rem; font-weight: 700; white-space: nowrap; color: var(--ink-soft); }
    .dt-tab.on { background: #e9d9b4; color: #3b2f1c; } .dt-tab.done::after { content: ' ✓'; color: var(--sage); }
    .dt-desk { display: grid; grid-template-columns: 1fr 290px; gap: 20px; align-items: start; }
    .dt-folder { padding: 14px; border-radius: 4px 16px 16px 16px; background: #e9d9b4; box-shadow: var(--shadow-lg); }
    .dt-paper { position: relative; padding: 26px 26px 30px; background: #fffdf7; color: #2b2620; border-radius: 4px;
      background-image: repeating-linear-gradient(transparent 0 51px, #e4ecf3 51px 52px); box-shadow: 0 1px 3px rgba(0,0,0,.15); }
    .dt-label { display: inline-block; margin-bottom: 8px; padding: 2px 12px; font-family: var(--hand); font-size: 1.35rem; background: #fff3a8; transform: rotate(-1.5deg); }
    .dt-text { margin: 0; font-family: var(--display); font-size: 1.28rem; line-height: 52px; }
    .dt-w { position: relative; font: inherit; color: inherit; background: none; border: 0; padding: 0 1px; cursor: pointer; border-radius: 4px; transition: background .15s; }
    .dt-w:hover:not(:disabled) { background: rgba(59, 130, 196, .14); }
    .dt-w:focus-visible { outline: 2px solid #3b82c4; }
    .dt-w:disabled { cursor: default; opacity: 1; color: inherit; }
    .dt-w.found, .dt-w.shown { outline: 2.5px solid #d62b1f; outline-offset: 1px; border-radius: 45% 40% 50% 42%; color: #b3261e; }
    .dt-w.shown { outline-style: dashed; outline-color: #b7791f; color: #8a5a12; }
    .dt-w.found.first { animation: dt-circle .45s ease; }
    @keyframes dt-circle { from { outline-offset: 10px; outline-color: transparent; } }
    .dt-fix { position: absolute; bottom: 92%; inset-inline-start: -2px; white-space: nowrap; font-family: var(--hand); font-size: 1.6rem; font-weight: 700; line-height: 1; color: #d62b1f;
      transform: rotate(-4deg); pointer-events: none; animation: dt-write .5s ease both; }
    .dt-w.shown .dt-fix { color: var(--mustard-ink); }
    @keyframes dt-write { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
    .dt-w.false { text-decoration: line-through wavy #d62b1f; animation: dt-shake .35s; opacity: .7; }
    @keyframes dt-shake { 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
    .dt-stamp { position: absolute; top: 18px; inset-inline-end: 18px; padding: 4px 12px; border: 3px solid #2f7a50; color: #2f7a50; border-radius: 6px;
      font-family: var(--mono); font-weight: 800; text-transform: uppercase; transform: rotate(8deg); animation: dt-stamp .4s cubic-bezier(.2, 1.6, .4, 1) both; background: rgba(255,255,255,.7); }
    @keyframes dt-stamp { from { opacity: 0; transform: rotate(8deg) scale(2); } }
    .dt-side { display: grid; gap: 14px; position: sticky; top: 90px; }
    .dt-box { padding: 16px; border-radius: 16px; background: var(--paper-2); border: 1.5px solid var(--ink); box-shadow: 4px 4px 0 var(--g1); }
    .dt-box h2 { margin: 0 0 10px; font-size: .78rem; font-family: var(--mono); letter-spacing: .08em; text-transform: uppercase; }
    .dt-slots { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .dt-slot { display: grid; grid-template-columns: 30px 1fr; gap: 8px; align-items: start; font-size: .92rem; }
    .dt-slot > span { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; border: 2px dashed var(--rule); color: var(--ink-soft); }
    .dt-slot.found > span { border: 0; background: var(--gd); color: var(--on-accent); animation: dt-stamp .4s ease; } .dt-slot.shown > span { border-color: #b7791f; color: var(--mustard-ink); }
    .dt-slot p { margin: 0; } .dt-slot .why { color: var(--ink-soft); font-size: .85rem; }
    .dt-false { display: flex; align-items: center; justify-content: space-between; font-size: .92rem; }
    .dt-false b { color: var(--danger-ink); letter-spacing: 2px; }
    .dt-help { margin: 0 0 12px; }
    .dt-end-files { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; width: 100%; }
    .dt-end-files div { padding: 12px; border-radius: 4px 12px 12px 12px; background: #e9d9b4; color: #3b2f1c; text-align: start; }
    .dt-end-files strong { display: block; font-family: var(--display); }
    .dt-closed { display: inline-block; padding: 6px 18px; border: 4px solid var(--danger); color: var(--danger-ink); font-family: var(--mono); font-weight: 800; font-size: 1.4rem;
      text-transform: uppercase; transform: rotate(-6deg); animation: dt-stamp .5s cubic-bezier(.2, 1.6, .4, 1) both; }
    @media (max-width: 800px) {
      .dt-desk { grid-template-columns: minmax(0, 1fr); } .dt-side { position: static; grid-template-columns: minmax(0, 1fr); }
      .dt-paper { padding: 22px 16px 24px; background-size: auto; } .dt-text { font-size: 1.12rem; line-height: 52px; }
      .dt-folder { padding: 8px; }
    }
    @media (prefers-reduced-motion: reduce) { .dt-w, .dt-fix, .dt-stamp, .dt-slot > span, .dt-closed { animation: none !important; } }
  `],
  template: `
    @if (!round()) {
      <app-game-intro game="detective" [busy]="loading()" (start)="start()" />
      @if (error()) { <p class="error">{{ error() }}</p> }
    } @else if (end(); as r) {
      <div class="g-detective gm-finish">
        <span class="dt-closed">{{ i18n.t('dt.closed') }}</span>
        <app-game-end [result]="r" (replay)="start()">
          <div class="dt-end-files">
            @for (t of round()!.texts; track $index; let i = $index) {
              <div><strong dir="auto">{{ t.title }}</strong><span class="small">🔍 {{ foundBy()[i] ?? 0 }} / {{ t.errors.length }}</span></div>
            }
          </div>
        </app-game-end>
      </div>
    } @else {
      @let rd = round()!;
      @let t = rd.texts[index()];
      <header class="gbar g-detective">
        <a routerLink="/jeux" class="gbar-back" [attr.aria-label]="i18n.t('games.title')"><app-icon name="back" [size]="18" /></a>
        <span class="gbar-title"><app-icon name="search" [size]="18" /> {{ i18n.t('game.detective.title') }}</span>
        <span class="gbar-stat">{{ i18n.t('dt.points', { n: points() }) }}</span>
      </header>
      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="g-detective">
        <div class="dt-tabs" role="list">
          @for (x of rd.texts; track $index; let i = $index) {
            <span class="dt-tab" role="listitem" [class.on]="i === index()" [class.done]="i < index()">{{ i18n.t('dt.file', { n: i + 1 }) }}</span>
          }
        </div>
        <div class="dt-desk">
          <div class="dt-folder">
            <article class="dt-paper">
              @if (solved()) { <span class="dt-stamp">{{ i18n.t('dt.solved') }}</span> }
              <span class="dt-label" dir="auto">{{ t.title }}</span>
              <p class="dt-text" dir="auto">
                @for (tok of tokens(); track $index; let i = $index) {
                  @if (tok.word) {
                    @let isFound = tok.error !== null && found().has(tok.error);
                    @let isShown = tok.error !== null && !isFound && revealed();
                    <button type="button" class="dt-w" [class.found]="isFound" [class.shown]="isShown" [class.first]="isFirst(i)"
                            [class.false]="falseTaps().has(i)" [disabled]="done() || isFound || falseTaps().has(i)" (click)="tap(i, tok)">{{ tok.text }}@if ((isFound || isShown) && isFirst(i)) {<span class="dt-fix" aria-hidden="true">{{ t.errors[tok.error!].right }}</span>}</button>
                  } @else { <span>{{ tok.text }}</span> }
                }
              </p>
            </article>
          </div>

          <aside class="dt-side">
            <div class="dt-box">
              <h2>{{ i18n.t('dt.evidence') }} · {{ found().size }}/{{ t.errors.length }}</h2>
              @if (!found().size && !revealed()) { <p class="dt-help small muted">{{ i18n.t('games.detectiveHelp', { n: t.errors.length }) }}</p> }
              <ul class="dt-slots">
                @for (e of t.errors; track $index; let i = $index) {
                  <li class="dt-slot" [class.found]="found().has(i)" [class.shown]="!found().has(i) && revealed()">
                    <span>{{ found().has(i) ? '✓' : revealed() ? '!' : '?' }}</span>
                    @if (found().has(i) || revealed()) {
                      <div><p dir="auto"><s>{{ e.wrong }}</s> → <strong>{{ e.right }}</strong></p><p class="why" dir="auto">{{ e.explanation }}</p></div>
                    } @else { <p class="muted">{{ i18n.t('dt.hidden') }}</p> }
                  </li>
                }
              </ul>
            </div>
            <div class="dt-box dt-false">
              <span>{{ i18n.t('dt.falseLeads') }}</span>
              <b aria-label="{{ falseTaps().size }}">{{ falseTaps().size ? '✗'.repeat(falseTaps().size) : '0' }}</b>
            </div>
            @if (!done()) {
              <button type="button" class="secondary" (click)="revealed.set(true)">{{ i18n.t('games.reveal') }}</button>
            } @else {
              <button type="button" class="primary" (click)="next()">{{ index() + 1 < rd.texts.length ? i18n.t('dt.nextFile') : i18n.t('dt.close') }}</button>
            }
          </aside>
        </div>
      </div>
    }
  `,
})
export class GameDetectivePage {
  private games = inject(GamesService);
  i18n = inject(I18n);

  round = signal<DetectiveRound | null>(null);
  loading = signal(false);
  index = signal(0);
  found = signal(new Set<number>());
  falseTaps = signal(new Set<number>());
  revealed = signal(false);
  /** Fautes trouvées dans chaque dossier (pour le récapitulatif). */
  foundBy = signal<(number | undefined)[]>([]);
  end = signal<FinishResult | null>(null);
  error = signal<string | null>(null);
  /** Points : +1 par faute trouvée, −0,5 par fausse piste. */
  private raw = signal(0);
  private maxPoints = 0;
  points = computed(() => Math.max(0, Math.round(this.raw() * 10) / 10));

  tokens = computed<Token[]>(() => {
    const t = this.round()?.texts[this.index()];
    return t ? tokenize(t.text, t.errors) : [];
  });
  solved = computed(() => {
    const t = this.round()?.texts[this.index()];
    return !!t && this.found().size === t.errors.length;
  });
  done = computed(() => this.solved() || this.revealed());

  /** Premier mot d'une faute (sa correction s'écrit au-dessus). */
  isFirst(i: number) {
    const toks = this.tokens();
    const e = toks[i]?.error;
    if (e === null || e === undefined) return false;
    for (let k = i - 1; k >= 0; k--) if (toks[k].word) return toks[k].error !== e;
    return true;
  }

  async start() {
    this.loading.set(true);
    this.round.set(null); this.end.set(null); this.error.set(null);
    this.index.set(0); this.raw.set(0); this.maxPoints = 0; this.foundBy.set([]);
    this.resetText();
    try {
      const rd = await this.games.startDetective();
      this.maxPoints = rd.texts.reduce((s, t) => s + t.errors.length, 0);
      this.round.set(rd);
    } catch (e) { this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  tap(i: number, tok: Token) {
    if (tok.error !== null) {
      this.found.update(s => new Set(s).add(tok.error!));
      this.raw.update(p => p + 1);
    } else {
      this.falseTaps.update(s => new Set(s).add(i));
      this.raw.update(p => p - 0.5);
    }
  }

  async next() {
    const rd = this.round();
    if (!rd) return;
    this.foundBy.update(f => { const n = [...f]; n[this.index()] = this.found().size; return n; });
    if (this.index() + 1 < rd.texts.length) {
      this.index.update(i => i + 1);
      this.resetText();
      return;
    }
    const score = Math.max(0, Math.round((this.raw() / Math.max(1, this.maxPoints)) * 100));
    try { this.end.set(await this.games.finish('detective', rd.id, score)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  private resetText() {
    this.found.set(new Set());
    this.falseTaps.set(new Set());
    this.revealed.set(false);
  }
}
