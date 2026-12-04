import { HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';

/** Nombre de requêtes en cours : la barre de chargement en haut de page s'affiche tant qu'il y en a. */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly pending = signal(0);
  readonly busy = computed(() => this.pending() > 0);
  start() { this.pending.update(n => n + 1); }
  stop() { this.pending.update(n => Math.max(0, n - 1)); }
}

/** Requêtes de fond qui ont déjà leur propre indicateur, ou qui ne bloquent rien. */
const QUIET = ['/api/credits', '/api/legal', '/api/speaking/calls'];

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  if (QUIET.some(p => req.url.startsWith(p))) return next(req);
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};
