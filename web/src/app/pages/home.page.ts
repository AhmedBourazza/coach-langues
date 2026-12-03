import { AfterViewInit, Component, DestroyRef, ElementRef, OnInit, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { LegalService } from '../core/legal';
import { apiError } from '../core/models';
import { AuthService } from '../core/auth.service';
import { LogoComponent } from '../core/logo.component';
import { I18n } from '../core/i18n';
import { TextKey } from '../core/i18n/en';
import { sceneImage, sceneText } from '../core/scenes';


/** Écran d'accueil : peu de texte, des photos, un seul appel à l'action. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, LogoComponent],
  template: `
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow">{{ i18n.t('home.eyebrow') }}</span>
        <h1 class="hero-title">{{ i18n.t('home.title') }} <em>{{ i18n.t('home.titleEm') }}</em></h1>
        <p class="hero-rotator" aria-live="off">
          {{ i18n.t('home.placeLead') }}
          @for (p of [places[place()]]; track p) { <span class="rotating">{{ i18n.t(p) }}</span> }
        </p>
        <p class="hero-sub"><strong>{{ i18n.t('home.sub1') }}</strong> {{ i18n.t('home.sub2') }}</p>
        <div class="hero-cta">
          @if (auth.profile()) {
            <a class="primary" routerLink="/scenes">{{ i18n.t('home.go') }}</a>
          } @else {
            <a class="primary" routerLink="/login" [queryParams]="{ mode: 'register' }">{{ i18n.t('home.start') }}</a>
            <a class="link" routerLink="/login">{{ i18n.t('home.haveAccount') }}</a>
          }
        </div>
        @if (!auth.profile() && legal.info()?.demoEnabled) {
          <div class="demo-cta">
            <button type="button" class="secondary" (click)="tryDemo()" [disabled]="demoLoading()">
              @if (demoLoading()) { <span class="spinner" aria-hidden="true"></span> {{ i18n.t('home.demoLoading') }} }
              @else { ▶ {{ i18n.t('home.demo') }} }
            </button>
            @if (demoError()) { <p class="error small">{{ demoError() }}</p> }
          </div>
        }
      </div>

      <figure class="hero-photo">
        <img src="images/friends.webp" width="1024" height="1536" fetchpriority="high"
             [alt]="i18n.t('home.heroAlt')" />
        <span class="bubble-tag tag-1">« Can I join you? »</span>
        <span class="bubble-tag tag-2"><s>I want eat</s> → I want to eat</span>
      </figure>
    </section>

    <section class="promo" data-reveal [attr.aria-label]="i18n.t('home.videoAria')">
      <div class="promo-copy">
        <span class="eyebrow">{{ i18n.t('home.videoEyebrow') }}</span>
        <h2>{{ i18n.t('home.videoTitle') }}</h2>
        <p class="muted">{{ i18n.t('home.videoSub') }}</p>
      </div>
      <div class="promo-phone">
        <!-- Vidéo en français pour le site en français, en anglais pour les autres langues. -->
        @let v = videoLang();
        <video [src]="'videos/replique-' + v + '.mp4'" [poster]="'videos/poster-' + v + '.jpg'" controls playsinline preload="none"
               width="360" height="640" [attr.aria-label]="i18n.t('home.videoAria')"></video>
      </div>
    </section>

    <section class="steps" data-reveal [attr.aria-label]="i18n.t('home.steps')">
      @for (s of steps; track s.no) {
        <div class="step">
          <span class="step-icon" aria-hidden="true" [innerHTML]="s.icon"></span>
          <span class="step-text">
            <span class="step-no">{{ s.no }}</span>
            <strong>{{ i18n.t(s.label) }}</strong>
            <span class="muted small">{{ i18n.t(s.desc) }}</span>
          </span>
        </div>
      }
    </section>

    <section class="features" data-reveal>
      <div class="section-head">
        <span class="eyebrow">{{ i18n.t('home.featEyebrow') }}</span>
        <h2>{{ i18n.t('home.featTitle') }}</h2>
      </div>
      <div class="feature-grid">
        @for (f of features; track f.title) {
          <div class="feature">
            <span class="feature-emoji" aria-hidden="true">{{ f.emoji }}</span>
            <strong>{{ i18n.t(f.title) }}</strong>
            <span class="muted">{{ i18n.t(f.desc) }}</span>
          </div>
        }
      </div>
    </section>

    <section class="showcase" data-reveal>
      <div class="section-head">
        <span class="eyebrow">{{ i18n.t('home.showEyebrow') }}</span>
        <h2>{{ i18n.t('home.showTitle') }}</h2>
      </div>
      <div class="scene-photos">
        @for (c of scenes; track c.slug; let i = $index) {
          <figure class="photo-ticket">
            <img [src]="img(c.slug)" [alt]="text(c.slug, 'alt')" loading="lazy" width="600" height="400" />
            <figcaption>
              <span class="scene-no">SC. {{ (i + 1).toString().padStart(2, '0') }} <span class="badge">{{ c.level }}</span></span>
              <span class="scene-title">{{ text(c.slug, 'title') }}</span>
            </figcaption>
          </figure>
        }
      </div>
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
        <p class="muted">{{ i18n.t('home.demoSub') }}</p>
      </div>
    </section>

    <section class="finale" data-reveal>
      <app-logo size="large" [wordmark]="false" />
      <h2>{{ i18n.t('home.finale') }}</h2>
      @if (auth.profile()) {
        <a class="primary inverse" routerLink="/scenes">{{ i18n.t('home.go') }}</a>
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
      this.router.navigateByUrl('/scenes');
    } catch (e) {
      this.demoError.set(apiError(e));
      this.demoLoading.set(false);
    }
  }
  img = sceneImage;
  text = (slug: string, field: 'title' | 'alt' | 'role') => sceneText(this.i18n, slug, field);
  private sanitizer = inject(DomSanitizer);

  ngOnInit() {
    // Charge le profil si un jeton existe, pour adapter les boutons (« Aller en scène »).
    this.auth.ensureProfile();
    this.legal.load();
  }

  // Icônes SVG statiques écrites ici (aucune donnée externe), marquées comme sûres pour l'affichage.
  steps = [
    { no: '01', label: 'home.step1' as TextKey, desc: 'home.step1Desc' as TextKey, icon: this.sanitizer.bypassSecurityTrustHtml(ICON_TICKET) },
    { no: '02', label: 'home.step2' as TextKey, desc: 'home.step2Desc' as TextKey, icon: this.sanitizer.bypassSecurityTrustHtml(ICON_MIC) },
    { no: '03', label: 'home.step3' as TextKey, desc: 'home.step3Desc' as TextKey, icon: this.sanitizer.bypassSecurityTrustHtml(ICON_STAR) },
  ];

  features = [
    { emoji: '🎭', title: 'home.feat1' as TextKey, desc: 'home.feat1Desc' as TextKey },
    { emoji: '📞', title: 'home.feat2' as TextKey, desc: 'home.feat2Desc' as TextKey },
    { emoji: '🖍️', title: 'home.feat3' as TextKey, desc: 'home.feat3Desc' as TextKey },
    { emoji: '🎮', title: 'home.feat4' as TextKey, desc: 'home.feat4Desc' as TextKey },
  ];

  /** Lieux qui défilent sous le titre. */
  places: TextKey[] = ['home.place1', 'home.place2', 'home.place3', 'home.place4'];
  place = signal(0);
  private host = inject(ElementRef<HTMLElement>);
  private destroyRef = inject(DestroyRef);

  ngAfterViewInit() {
    const timer = setInterval(() => this.place.update(i => (i + 1) % this.places.length), 2600);
    // Les sections apparaissent en glissant quand on les atteint ; la démo se rejoue à chaque passage.
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) e.target.classList.add('in');
        else if (e.target.classList.contains('demo')) e.target.classList.remove('in');
      }
    }, { threshold: 0.2 });
    this.host.nativeElement.querySelectorAll('[data-reveal]').forEach((el: Element) => io.observe(el));
    this.destroyRef.onDestroy(() => { clearInterval(timer); io.disconnect(); });
  }

  scenes = [
    { slug: 'restaurant', level: 'A1' },
    { slug: 'hotel', level: 'A1' },
    { slug: 'job-interview', level: 'B1' },
    { slug: 'small-talk', level: 'A2' },
  ];
}

const svg = (body: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON_TICKET = svg('<path d="M5 9h22v4a3 3 0 0 0 0 6v4H5v-4a3 3 0 0 0 0-6z"/><path d="M19 9v14" stroke-dasharray="2 2.5"/>');
const ICON_MIC = svg('<rect x="12" y="4" width="8" height="15" rx="4"/><path d="M8 15a8 8 0 0 0 16 0M16 23v5M11 28h10"/>');
const ICON_STAR = svg('<circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="7.5" stroke-dasharray="1.5 2"/><path d="M16 11.5l1.4 2.9 3.1.4-2.3 2.2.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.2 3.1-.4z"/>');
