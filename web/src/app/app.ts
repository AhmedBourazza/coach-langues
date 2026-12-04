import { LoadingService } from './core/loading';
import { IconComponent } from './core/icon.component';
import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/auth.service';
import { I18n, SITE_LANGS, SiteLang } from './core/i18n';
import { CreditsComponent } from './core/credits';
import { DictationBarComponent } from './core/dictation-bar.component';
import { LogoComponent } from './core/logo.component';
import { SignatureComponent } from './core/signature.component';
import { ThemeService } from './core/theme';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LogoComponent, SignatureComponent, CreditsComponent, DictationBarComponent, IconComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  protected auth = inject(AuthService);
  protected i18n = inject(I18n);
  protected theme = inject(ThemeService);
  protected loading = inject(LoadingService);
  protected langs = SITE_LANGS;

  protected menuOpen = signal(false);   // menu mobile
  protected accountOpen = signal(false); // menu du compte (avatar)
  protected initial = computed(() => (this.auth.profile()?.displayName.trim()[0] ?? '?').toUpperCase());

  constructor() {
    // Les menus se ferment à chaque changement de page.
    inject(Router).events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => this.closeMenus());
  }

  setLang(code: string) {
    this.i18n.set(code as SiteLang);
  }

  toggleAccount(event: Event) {
    event.stopPropagation();
    this.accountOpen.update(o => !o);
  }

  logout() {
    this.closeMenus();
    this.auth.logout();
  }

  @HostListener('document:click')
  @HostListener('document:keydown.escape')
  closeMenus() {
    this.menuOpen.set(false);
    this.accountOpen.set(false);
  }
}
