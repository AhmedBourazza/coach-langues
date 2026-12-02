import { Router } from '@angular/router';
import { I18n } from '../../core/i18n';
import { LegalInfo } from '../../core/legal';

/** Échappe une valeur de configuration avant de l'insérer dans du HTML. */
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Remplace {publisher}, {contact}, {host} et {years} par les valeurs de la configuration. */
export function fillLegal(html: string, info: LegalInfo | null, i18n: I18n): string {
  const todo = { en: '[to be completed]', fr: '[à renseigner]', ar: '[يُستكمل لاحقًا]' }[i18n.lang()];
  const publisher = info?.publisherName ? escapeHtml(info.publisherName) : todo;
  const contact = info?.contactEmail
    ? `<a href="mailto:${escapeHtml(info.contactEmail)}">${escapeHtml(info.contactEmail)}</a>`
    : todo;
  const host = info?.hostName ? ` (${escapeHtml(info.hostName)}${info.hostCountry ? ', ' + escapeHtml(info.hostCountry) : ''})` : '';
  const days = info?.inactiveAccountDays ?? 730;
  const years = days % 365 === 0
    ? { en: `${days / 365} years`, fr: `${days / 365} ans`, ar: `${days / 365} سنوات` }[i18n.lang()]
    : { en: `${days} days`, fr: `${days} jours`, ar: `${days} يومًا` }[i18n.lang()];
  return html.split('{publisher}').join(publisher).split('{contact}').join(contact)
    .split('{host}').join(host).split('{years}').join(years);
}

/** Les liens internes du texte légal naviguent dans l'application, sans recharger la page. */
export function routeInternalLinks(event: MouseEvent, router: Router) {
  const a = (event.target as HTMLElement).closest('a');
  const href = a?.getAttribute('href');
  if (!a || !href?.startsWith('/') || a.target === '_blank' || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  router.navigateByUrl(href);
}
