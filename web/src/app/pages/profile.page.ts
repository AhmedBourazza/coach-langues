import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { I18n, siteLangFor } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { CefrLevel, LEVEL_CODES, NATIVE_LANGUAGES, TARGET_LANGUAGES, apiError } from '../core/models';
import { SpeechService } from '../core/speech.service';
import { ThemeService } from '../core/theme';
import { PasswordToggleComponent } from '../core/password-toggle.component';

/** Profil : identité, apprentissage, préférences, données personnelles. */
@Component({
  selector: 'app-profile',
  imports: [FormsModule, RouterLink, PasswordToggleComponent],
  template: `
    @if (auth.profile(); as p) {
      <div class="profile-page">
        <header class="profile-hero">
          <span class="big-avatar" aria-hidden="true">{{ initial() }}</span>
          <div>
            <h1><bdi>{{ p.displayName }}</bdi></h1>
            <div class="meta">
              <bdi>{{ p.email }}</bdi>
              <span class="pill">{{ i18n.t('profile.since', { level: p.level }) }}</span>
              <span class="pill" [class.premium]="p.isPremium">{{ p.isPremium ? i18n.t('profile.premium') : i18n.t('profile.free') }}</span>
            </div>
          </div>
        </header>

        <section class="profile-section" aria-labelledby="learning">
          <h2 id="learning">{{ i18n.t('profile.learning') }}</h2>
          <form (ngSubmit)="save()" #f="ngForm">
            <label>{{ i18n.t('onb.name') }}
              <input name="displayName" [(ngModel)]="displayName" required maxlength="50" />
            </label>
            <div class="field-row">
              <label>{{ i18n.t('profile.mainLang') }}
                <select name="native" [(ngModel)]="nativeLanguage" required>
                  @for (code of nativeOptions; track code) { <option [value]="code">{{ lang(code) }}</option> }
                </select>
                <span class="muted small">{{ mainLangNote() }}</span>
              </label>
              <label>{{ i18n.t('onb.learn') }}
                <select name="target" [(ngModel)]="targetLanguage" required>
                  @for (code of targetOptions; track code) { <option [value]="code">{{ lang(code) }}</option> }
                </select>
              </label>
            </div>
            <fieldset>
              <legend>{{ i18n.t('onb.level') }}</legend>
              <div class="chips">
                @for (l of levels; track l) {
                  <button type="button" class="chip" [class.selected]="level === l" (click)="level = l">{{ levelLabel(l) }}</button>
                }
              </div>
            </fieldset>
            <label><span>{{ i18n.t('onb.goal') }} <span class="muted small">{{ i18n.t('onb.optional') }}</span></span>
              <input name="goal" [(ngModel)]="goal" maxlength="100" [placeholder]="i18n.t('onb.goalPh')" />
            </label>
            @if (saveError()) { <p class="error">{{ saveError() }}</p> }
            <div class="row-actions">
              <button class="primary" type="submit" [disabled]="saving() || f.invalid">
                {{ saving() ? i18n.t('profile.saving') : i18n.t('profile.save') }}
              </button>
              @if (saved()) { <span class="ok small">{{ i18n.t('profile.saved') }}</span> }
            </div>
          </form>
        </section>

        <section class="profile-section" aria-labelledby="prefs">
          <h2 id="prefs">{{ i18n.t('profile.prefs') }}</h2>
          <div class="setting">
            <span>{{ i18n.t('profile.theme') }}</span>
            <div class="segmented" role="group" [attr.aria-label]="i18n.t('profile.theme')">
              <button type="button" [class.on]="theme.theme() === 'light'" (click)="theme.theme() !== 'light' && theme.toggle()">☀ {{ i18n.t('profile.light') }}</button>
              <button type="button" [class.on]="theme.theme() === 'dark'" (click)="theme.theme() !== 'dark' && theme.toggle()">☾ {{ i18n.t('profile.dark') }}</button>
            </div>
          </div>
          @if (speech.canSpeak) {
            <div class="setting">
              <span id="autoread">{{ i18n.t('profile.autoRead') }}</span>
              <span class="switch">
                <input type="checkbox" aria-labelledby="autoread" [checked]="speech.autoRead()"
                       (change)="speech.setAutoRead($any($event.target).checked)" />
                <span></span>
              </span>
            </div>
          }
        </section>

        @if (!p.isDemo) {
        <section class="profile-section" aria-labelledby="security">
          <h2 id="security">{{ i18n.t('profile.security') }}</h2>
          @if (p.hasPassword !== false) {
            <form (ngSubmit)="changePassword()" #pw="ngForm" class="security-form">
              <h3>{{ i18n.t('profile.changePassword') }}</h3>
              <div class="field-row stack-sm">
                <label>{{ i18n.t('profile.currentPassword') }}
                  <input name="currentPassword" type="password" [(ngModel)]="currentPassword" required autocomplete="current-password" />
                </label>
                <div class="password-field">
                  <label for="profile-new-password">{{ i18n.t('profile.newPassword') }}</label>
                  <input id="profile-new-password" name="newPassword" [type]="showNew() ? 'text' : 'password'" [(ngModel)]="newPassword"
                         required minlength="8" maxlength="128" autocomplete="new-password" aria-describedby="profile-pw-hint" />
                  <app-password-toggle for="profile-new-password" [(shown)]="showNew" />
                </div>
              </div>
              <p id="profile-pw-hint" class="muted small field-hint">{{ i18n.t('login.passwordHint') }}</p>
              @if (passwordError()) { <p class="error" role="alert">{{ passwordError() }}</p> }
              <div class="row-actions">
                <button class="secondary" type="submit" [disabled]="changingPassword() || pw.invalid">
                  {{ changingPassword() ? i18n.t('profile.changingPassword') : i18n.t('profile.changePassword') }}
                </button>
                @if (passwordChanged()) { <span class="ok small" role="status">{{ i18n.t('profile.passwordChanged') }}</span> }
              </div>
            </form>
          } @else {
            <div class="data-row">
              <p class="muted">{{ i18n.t('profile.noPassword') }}</p>
              <button type="button" class="secondary" (click)="sendPasswordLink()" [disabled]="sendingLink() || linkSent()">
                {{ i18n.t('profile.setPassword') }}
              </button>
            </div>
            @if (linkSent()) { <p class="ok small" role="status">{{ i18n.t('profile.linkSent', { email: p.email }) }}</p> }
            @if (linkError()) { <p class="error" role="alert">{{ linkError() }}</p> }
          }
          <div class="data-row security-row">
            <div>
              <strong>{{ i18n.t('profile.logoutAll') }}</strong>
              <p class="muted small">{{ i18n.t('profile.logoutAllDesc') }}</p>
            </div>
            @if (!confirmLogoutAll()) {
              <button type="button" class="secondary" (click)="confirmLogoutAll.set(true)">{{ i18n.t('profile.logoutAll') }}</button>
            }
          </div>
          @if (confirmLogoutAll()) {
            <div class="confirm-box" role="alertdialog" aria-labelledby="logout-all-q">
              <p id="logout-all-q"><strong>{{ i18n.t('profile.logoutAllConfirm') }}</strong></p>
              <div class="row-actions">
                <button type="button" class="primary" (click)="logoutEverywhere()" [disabled]="loggingOut()">{{ i18n.t('profile.logoutAllYes') }}</button>
                <button type="button" class="secondary" (click)="confirmLogoutAll.set(false)">{{ i18n.t('profile.cancel') }}</button>
              </div>
              @if (logoutError()) { <p class="error" role="alert">{{ logoutError() }}</p> }
            </div>
          }
        </section>
        }

        <section class="profile-section" aria-labelledby="data">
          <h2 id="data">{{ i18n.t('profile.data') }}</h2>
          <div class="data-row">
            <p class="muted">{{ i18n.t('profile.downloadDesc') }}</p>
            <button type="button" class="secondary" (click)="download()" [disabled]="downloading()">
              {{ downloading() ? i18n.t('profile.preparing') : i18n.t('profile.download') }}
            </button>
          </div>
          @if (downloadError()) { <p class="error">{{ downloadError() }}</p> }
        </section>

        <section class="profile-section danger" aria-labelledby="delete">
          <h2 id="delete">{{ i18n.t('profile.deleteTitle') }}</h2>
          <p>{{ i18n.t('profile.deleteDesc') }}</p>
          <form (ngSubmit)="remove()" #d="ngForm">
            @if (auth.profile()?.hasPassword === false) {
              <label>{{ i18n.t('profile.deleteEmail') }}
                <input name="confirmEmail" type="email" [(ngModel)]="confirmEmail" required autocomplete="off" [placeholder]="auth.profile()?.email ?? ''" />
              </label>
            } @else {
              <label>{{ i18n.t('profile.deletePassword') }}
                <input name="password" type="password" [(ngModel)]="password" required autocomplete="current-password" />
              </label>
            }
            <label class="check">
              <input type="checkbox" name="sure" [(ngModel)]="sure" required />
              <span>{{ i18n.t('profile.deleteConfirm') }}</span>
            </label>
            @if (deleteError()) { <p class="error">{{ deleteError() }}</p> }
            <div class="row-actions">
              <button type="submit" class="hangup" [disabled]="deleting() || d.invalid || !sure">
                {{ deleting() ? i18n.t('profile.deleting') : i18n.t('profile.deleteBtn') }}
              </button>
            </div>
          </form>
        </section>

        <p class="muted small"><a routerLink="/confidentialite">{{ i18n.t('profile.privacyLink') }}</a></p>
      </div>
    } @else {
      <div class="profile-page" role="status" [attr.aria-label]="i18n.t('load.profile')">
        <div class="profile-hero">
          <span class="skeleton sk-circle sk-avatar" aria-hidden="true"></span>
          <div class="sk-grow" aria-hidden="true"><div class="skeleton sk-title"></div><div class="skeleton sk-line w-50"></div></div>
        </div>
        @for (i of [1, 2]; track i) {
          <div class="profile-section" aria-hidden="true"><div class="skeleton sk-line w-30"></div><div class="skeleton sk-line w-90"></div><div class="skeleton sk-line w-70"></div></div>
        }
      </div>
    }
  `,
})
export class ProfilePage {
  private http = inject(HttpClient);
  auth = inject(AuthService);
  i18n = inject(I18n);
  theme = inject(ThemeService);
  speech = inject(SpeechService);

  levels = LEVEL_CODES;
  nativeOptions = NATIVE_LANGUAGES;
  targetOptions = TARGET_LANGUAGES;

  private p = this.auth.profile();
  displayName = this.p?.displayName ?? '';
  nativeLanguage: string = this.p?.nativeLanguage ?? 'fr';
  targetLanguage: string = this.p?.targetLanguage ?? 'en';
  level: CefrLevel = this.p?.level ?? 'A2';
  goal = this.p?.goal ?? '';

  initial = computed(() => (this.auth.profile()?.displayName.trim()[0] ?? '?').toUpperCase());
  saving = signal(false);
  saved = signal(false);
  saveError = signal<string | null>(null);
  downloading = signal(false);
  downloadError = signal<string | null>(null);
  deleting = signal(false);
  deleteError = signal<string | null>(null);
  password = '';
  confirmEmail = '';
  sure = false;

  currentPassword = '';
  newPassword = '';
  showNew = signal(false);
  changingPassword = signal(false);
  passwordChanged = signal(false);
  passwordError = signal<string | null>(null);
  sendingLink = signal(false);
  linkSent = signal(false);
  linkError = signal<string | null>(null);
  confirmLogoutAll = signal(false);
  loggingOut = signal(false);
  logoutError = signal<string | null>(null);

  lang = (code: string) => this.i18n.t(`language.${code}` as TextKey);
  levelLabel = (l: CefrLevel) => this.i18n.t(`level.${l}` as TextKey);

  /** Langue principale = interface + explications ; l'anglais remplace une langue dans laquelle le site n'est pas traduit. */
  mainLangNote() {
    const lang = this.lang(this.nativeLanguage);
    return siteLangFor(this.nativeLanguage) === this.nativeLanguage
      ? this.i18n.t('profile.mainLangNote', { lang })
      : this.i18n.t('profile.mainLangNoteEn', { lang });
  }

  async save() {
    this.saving.set(true);
    this.saved.set(false);
    this.saveError.set(null);
    try {
      await this.auth.updateProfile({
        displayName: this.displayName, nativeLanguage: this.nativeLanguage, targetLanguage: this.targetLanguage,
        level: this.level, goal: this.goal || null,
      });
      this.saved.set(true);
    } catch (e) {
      this.saveError.set(apiError(e));
    } finally {
      this.saving.set(false);
    }
  }

  async download() {
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      const blob = await firstValueFrom(this.http.get('/api/profile/export', { responseType: 'blob' }));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mes-donnees-replique.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      this.downloadError.set(apiError(e, this.i18n.t('profile.downloadError')));
    } finally {
      this.downloading.set(false);
    }
  }

  async changePassword() {
    this.changingPassword.set(true);
    this.passwordChanged.set(false);
    this.passwordError.set(null);
    try {
      await this.auth.changePassword(this.currentPassword, this.newPassword);
      this.currentPassword = this.newPassword = '';
      this.passwordChanged.set(true);
    } catch (e) {
      this.passwordError.set(apiError(e));
    } finally {
      this.changingPassword.set(false);
    }
  }

  /** Compte Google sans mot de passe : lien par email pour en choisir un. */
  async sendPasswordLink() {
    this.sendingLink.set(true);
    this.linkError.set(null);
    try {
      await this.auth.forgotPassword(this.auth.profile()!.email);
      this.linkSent.set(true);
    } catch (e) {
      this.linkError.set(apiError(e));
    } finally {
      this.sendingLink.set(false);
    }
  }

  async logoutEverywhere() {
    this.loggingOut.set(true);
    this.logoutError.set(null);
    try {
      await this.auth.logoutEverywhere();
    } catch (e) {
      this.logoutError.set(apiError(e));
      this.loggingOut.set(false);
    }
  }

  async remove() {
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await firstValueFrom(this.http.post('/api/profile/delete', { password: this.password, email: this.confirmEmail }));
      try { localStorage.removeItem('coach.callConsent'); } catch { /* stockage indisponible */ }
      this.auth.logout();
    } catch (e) {
      this.deleteError.set(apiError(e));
    } finally {
      this.deleting.set(false);
    }
  }
}
