import { Injectable, computed, signal } from '@angular/core';

export type Theme = 'light' | 'dark';
const STORAGE_KEY = 'replique.theme';

/** Thème clair/sombre : suit l'ordinateur tant que l'utilisateur n'a pas choisi. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly chosen = signal<Theme | null>(readTheme());
  private readonly system = signal<Theme>(systemTheme());
  readonly theme = computed<Theme>(() => this.chosen() ?? this.system());

  constructor() {
    globalThis.matchMedia?.('(prefers-color-scheme: dark)')
      .addEventListener?.('change', e => this.system.set(e.matches ? 'dark' : 'light'));
    this.apply();
  }

  toggle() {
    const next: Theme = this.theme() === 'dark' ? 'light' : 'dark';
    this.chosen.set(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* stockage indisponible */ }
    this.apply();
  }

  private apply() {
    const root = globalThis.document?.documentElement;
    if (!root) return;
    const chosen = this.chosen();
    if (chosen) root.dataset['theme'] = chosen;
    else delete root.dataset['theme'];
  }
}

function readTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch { return null; }
}

function systemTheme(): Theme {
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
