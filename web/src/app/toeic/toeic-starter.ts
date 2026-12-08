import { Directive, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { apiError } from '../core/models';
import { StartRequest, ToeicService } from './toeic';

/** Démarre une séance puis ouvre l'écran de séance ; l'erreur éventuelle (rien à réviser…) reste affichée. */
@Directive()
export abstract class ToeicStarter {
  protected api = inject(ToeicService);
  protected router = inject(Router);
  busy = signal(false);
  startError = signal<string | null>(null);

  async start(req: StartRequest) {
    this.busy.set(true);
    this.startError.set(null);
    try {
      const attempt = await this.api.start(req);
      this.router.navigate(['/toeic/seance', attempt.id]);
    } catch (e) {
      this.startError.set(apiError(e));
      this.busy.set(false);
    }
  }
}
