import { Component, OnInit, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { LogoComponent } from '../core/logo.component';

interface SceneCard { title: string; img: string; alt: string; level: string }

/** Écran d'accueil : peu de texte, des photos, un seul appel à l'action. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, LogoComponent],
  template: `
    <section class="hero">
      <div class="hero-copy">
        <span class="eyebrow">Anglais · Français</span>
        <h1 class="hero-title">Donne la <em>réplique.</em></h1>
        <p class="hero-sub">Joue des scènes du quotidien.<br />Progresse en parlant.</p>
        <div class="hero-cta">
          @if (auth.profile()) {
            <a class="primary" routerLink="/coach">Aller en scène →</a>
          } @else {
            <a class="primary" routerLink="/login" [queryParams]="{ mode: 'register' }">Commencer gratuitement</a>
            <a class="link" routerLink="/login">J’ai un compte</a>
          }
        </div>
      </div>

      <figure class="hero-photo">
        <img src="images/friends.jpg" width="900" height="1350" fetchpriority="high"
             alt="Quatre amis rient et se tapent dans la main autour d'un thé" />
        <span class="bubble-tag tag-1">« Can I join you? »</span>
        <span class="bubble-tag tag-2"><s>I want eat</s> → I want to eat</span>
      </figure>
    </section>

    <section class="steps" aria-label="Comment ça marche">
      @for (s of steps; track s.no) {
        <div class="step">
          <span class="step-no">{{ s.no }}</span>
          <span class="step-icon" aria-hidden="true" [innerHTML]="s.icon"></span>
          <strong>{{ s.label }}</strong>
        </div>
      }
    </section>

    <section class="showcase">
      <div class="section-head">
        <span class="eyebrow">À l’affiche</span>
        <h2>Huit scènes, de A1 à C1</h2>
      </div>
      <div class="scene-photos">
        @for (c of scenes; track c.title; let i = $index) {
          <figure class="photo-ticket">
            <img [src]="c.img" [alt]="c.alt" loading="lazy" width="600" height="400" />
            <figcaption>
              <span class="scene-no">SC. {{ (i + 1).toString().padStart(2, '0') }} <span class="badge">{{ c.level }}</span></span>
              <span class="scene-title">{{ c.title }}</span>
            </figcaption>
          </figure>
        }
      </div>
    </section>

    <section class="demo" aria-label="Exemple de correction">
      <div class="demo-card">
        <div class="line coach">
          <span class="speaker">Le serveur</span>
          <p class="line-text">What would you like to drink?</p>
        </div>
        <div class="line learner">
          <span class="speaker">Toi</span>
          <p class="line-text">I would like a orange juice.</p>
          <div class="margin-notes">
            <div class="note"><s>a orange</s> → <strong>an orange</strong><span class="why">« an » devant une voyelle.</span></div>
          </div>
        </div>
      </div>
      <div class="demo-copy">
        <h2>Corrigé au stylo rouge.</h2>
        <p class="muted">À chaque réplique, sans casser la conversation.</p>
      </div>
    </section>

    <section class="finale">
      <app-logo size="large" [wordmark]="false" />
      <h2>Ton prochain rôle t’attend.</h2>
      @if (auth.profile()) {
        <a class="primary inverse" routerLink="/coach">Aller en scène →</a>
      } @else {
        <a class="primary inverse" routerLink="/login" [queryParams]="{ mode: 'register' }">Monter sur scène</a>
      }
    </section>

    <footer class="site-foot">
      <app-logo />
      <p class="muted small">
        Photos : Toa Heftiba, Vitaly Gariev, Helena Lopes, Resume Genius et LinkedIn Sales Solutions, via Unsplash.
      </p>
    </footer>
  `,
})
export class HomePage implements OnInit {
  auth = inject(AuthService);
  private sanitizer = inject(DomSanitizer);

  ngOnInit() {
    // Charge le profil si un jeton existe, pour adapter les boutons (« Aller en scène »).
    this.auth.ensureProfile();
  }

  // Icônes SVG statiques écrites ici (aucune donnée externe), marquées comme sûres pour l'affichage.
  steps = [
    { no: '01', label: 'Choisis une scène', icon: this.sanitizer.bypassSecurityTrustHtml(ICON_TICKET) },
    { no: '02', label: 'Parle ou écris', icon: this.sanitizer.bypassSecurityTrustHtml(ICON_MIC) },
    { no: '03', label: 'Lis ta critique', icon: this.sanitizer.bypassSecurityTrustHtml(ICON_STAR) },
  ];

  scenes: SceneCard[] = [
    { title: 'Commander au restaurant', img: 'images/restaurant.jpg', level: 'A1', alt: 'Un serveur prend la commande de trois clients dans un café' },
    { title: 'Arrivée à l’hôtel', img: 'images/hotel.jpg', level: 'A1', alt: 'Un client à la réception d’un hôtel' },
    { title: 'Entretien d’embauche', img: 'images/interview.jpg', level: 'B1', alt: 'Deux femmes se serrent la main lors d’un entretien' },
    { title: 'Discussion entre collègues', img: 'images/cafe.jpg', level: 'A2', alt: 'Quatre collègues discutent à la table d’un café' },
  ];
}

const svg = (body: string) =>
  `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON_TICKET = svg('<path d="M5 9h22v4a3 3 0 0 0 0 6v4H5v-4a3 3 0 0 0 0-6z"/><path d="M19 9v14" stroke-dasharray="2 2.5"/>');
const ICON_MIC = svg('<rect x="12" y="4" width="8" height="15" rx="4"/><path d="M8 15a8 8 0 0 0 16 0M16 23v5M11 28h10"/>');
const ICON_STAR = svg('<circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="7.5" stroke-dasharray="1.5 2"/><path d="M16 11.5l1.4 2.9 3.1.4-2.3 2.2.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.2 3.1-.4z"/>');
