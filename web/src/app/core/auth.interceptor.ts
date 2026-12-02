import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { I18n } from './i18n';

/** Ajoute le JWT aux appels /api et déconnecte l'utilisateur si le token a expiré. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const lang = inject(I18n).lang();
  const token = auth.token();
  const headers: Record<string, string> = req.url.startsWith('/api') ? { 'Accept-Language': lang } : {};
  if (token && req.url.startsWith('/api')) headers['Authorization'] = `Bearer ${token}`;
  const authed = Object.keys(headers).length ? req.clone({ setHeaders: headers }) : req;

  return next(authed).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && token && !req.url.startsWith('/api/auth')) auth.logout();
      return throwError(() => err);
    }),
  );
};
