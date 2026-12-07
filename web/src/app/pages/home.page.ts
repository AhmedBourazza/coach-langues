import { AfterViewInit, Component, DestroyRef, ElementRef, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LegalService } from '../core/legal';
import { apiError } from '../core/models';
import { AuthService } from '../core/auth.service';
import { LogoComponent } from '../core/logo.component';
import { BusyIconComponent } from '../core/wait-icons.component';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { imageSrcset, sceneImage, sceneSrcset, sceneText } from '../core/scenes';


/** Écran d'accueil : peu de texte, des photos, un seul appel à l'action. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, LogoComponent, BusyIconComponent],
  template: `
    <section class="hero">
      <div class="hero-copy">
        <h1 class="hero-title">{{ i18n.t('home.title') }} <em>{{ i18n.t('home.titleEm') }}</em></h1>
        <p class="hero-sub">{{ i18n.t('home.sub1') }}</p>
        <div class="hero-cta">
          @if (auth.profile()) {
            <a class="primary" routerLink="/aujourdhui">{{ i18n.t('home.go') }}</a>
          } @else {
            <a class="primary" routerLink="/login" [queryParams]="{ mode: 'register' }">{{ i18n.t('home.start') }}</a>
            <a class="link" routerLink="/login">{{ i18n.t('home.haveAccount') }}</a>
          }
        </div>
        @if (!auth.profile() && legal.info()?.demoEnabled) {
          <div class="demo-cta">
            <button type="button" class="secondary" (click)="tryDemo()" [disabled]="demoLoading()">
              @if (demoLoading()) { <app-busy-icon kind="key" /> {{ i18n.t('home.demoLoading') }} }
              @else { ▶ {{ i18n.t('home.demo') }} }
            </button>
            @if (demoError()) { <p class="error small">{{ demoError() }}</p> }
          </div>
        }
      </div>

      <figure class="hero-photo">
        <img sizes="(max-width: 860px) min(78vw, 340px), 420px" [srcset]="heroSrcset" src="images/friends.webp"
             width="1024" height="1536" fetchpriority="high"
             [alt]="i18n.t('home.heroAlt')" />
        <span class="bubble-tag tag-1">« Can I join you? »</span>
        <span class="bubble-tag tag-2"><s>I want eat</s> → I want to eat</span>
      </figure>
    </section>

    <section class="demo" data-reveal [attr.aria-label]="i18n.t('home.demoAria')">
      <div class="demo-card">
        <div class="line coach">
          <span class="speaker">{{ text('restaurant', 'role') }}</span>
          <p class="line-text">What would you like to drink?</p>
        </div>
        <div class="line learner">
          <span class="speaker">{{ i18n.t('common.you') }}</span>
          <p class="line-text"><span class="typed">I would like a orange juice.</span></p>
          <div class="margin-notes">
            <div class="note"><s>a orange</s> → <strong>an orange</strong><span class="why">{{ i18n.t('home.demoWhy') }}</span></div>
          </div>
        </div>
      </div>
      <div class="demo-copy">
        <h2>{{ i18n.t('home.demoTitle') }}</h2>
      </div>
    </section>

    <section class="promo" data-reveal [attr.aria-label]="i18n.t('home.videoAria')">
      <div class="promo-copy">
        <h2>{{ i18n.t('home.videoTitle') }}</h2>
      </div>
      <div class="promo-phone">
        <!-- Vidéo en français pour le site en français, en anglais pour les autres langues. -->
        @let v = videoLang();
        <video [src]="'videos/replique-' + v + '.mp4'" [poster]="'videos/poster-' + v + '.jpg'" controls playsinline preload="none"
               width="360" height="640" [attr.aria-label]="i18n.t('home.videoAria')"></video>
      </div>
    </section>

    <section class="features" data-reveal>
      <div class="feature-grid">
        @for (f of features; track f.title) {
          <div class="feature">
            <span class="feature-emoji" aria-hidden="true">{{ f.emoji }}</span>
            <strong>{{ i18n.t(f.title) }}</strong>
          </div>
        }
      </div>
    </section>

    <section class="showcase" data-reveal>
      <div class="section-head">
        <h2>{{ i18n.t('home.showTitle') }}</h2>
      </div>
      <div class="scene-photos">
        @for (c of scenes; track c.slug; let i = $index) {
          <figure class="photo-ticket">
            <img loading="lazy" sizes="(max-width: 860px) 50vw, 270px" [srcset]="srcset(c.slug)" [src]="img(c.slug)"
                 [alt]="text(c.slug, 'alt')" width="600" height="400" />
            <figcaption>
              <span class="scene-no">{{ (i + 1).toString().padStart(2, '0') }} <span class="badge">{{ c.level }}</span></span>
              <span class="scene-title">{{ text(c.slug, 'title') }}</span>
            </figcaption>
          </figure>
        }
      </div>
    </section>

    <section class="finale" data-reveal>
      <app-logo size="large" [wordmark]="false" />
      <h2>{{ i18n.t('home.finale') }}</h2>
      @if (auth.profile()) {
        <a class="primary inverse" routerLink="/aujourdhui">{{ i18n.t('home.go') }}</a>
      } @else {
        <a class="primary inverse" routerLink="/login" [queryParams]="{ mode: 'register' }">{{ i18n.t('home.finaleCta') }}</a>
      }
    </section>
  `,
})
export class HomePage implements OnInit, AfterViewInit {
  auth = inject(AuthService);
  i18n = inject(I18n);
  videoLang = () => (this.i18n.lang() === 'fr' ? 'fr' : 'en');
  legal = inject(LegalService);
  private router = inject(Router);
  demoLoading = signal(false);
  demoError = signal<string | null>(null);

  /** Démo pour les visiteurs (recruteurs) : un compte temporaire, directement sur les scènes. */
  async tryDemo() {
    this.demoLoading.set(true);
    this.demoError.set(null);
    try {
      await this.auth.demo();
      this.router.navigateByUrl('/aujourdhui');
    } catch (e) {
      this.demoError.set(apiError(e));
      this.demoLoading.set(false);
    }
  }
  img = sceneImage;
  srcset = sceneSrcset;
  heroSrcset = imageSrcset('friends', 1024);
  text = (slug: string, field: 'title' | 'alt' | 'role') => sceneText(this.i18n, slug, field);

  ngOnInit() {
    // Charge le profil si un jeton existe, pour adapter les boutons (« Aller en scène »).
    this.auth.ensureProfile();
    this.legal.load();
  }

  features = [
    { emoji: '📞', title: 'home.feat2' as TextKey },
    { emoji: '🎙️', title: 'home.feat1' as TextKey },
    { emoji: '🖍️', title: 'home.feat3' as TextKey },
    { emoji: '🎮', title: 'home.feat4' as TextKey },
  ];

  private host = inject(ElementRef<HTMLElement>);
  private destroyRef = inject(DestroyRef);

  ngAfterViewInit() {
    // Les sections apparaissent en glissant quand on les atteint ; la démo se rejoue à chaque passage.
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) e.target.classList.add('in');
        else if (e.target.classList.contains('demo')) e.target.classList.remove('in');
      }
    }, { threshold: 0.2 });
    this.host.nativeElement.querySelectorAll('[data-reveal]').forEach((el: Element) => io.observe(el));
    this.destroyRef.onDestroy(() => io.disconnect());
  }

  scenes = [
    { slug: 'restaurant', level: 'A1' },
    { slug: 'hotel', level: 'A1' },
    { slug: 'job-interview', level: 'B1' },
    { slug: 'small-talk', level: 'A2' },
  ];
}

