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
  const training = info?.aiProviderMayTrain
    ? {
        en: 'During this free demo phase, the provider may use this content to improve its services, and it may be read by its reviewers: <strong>never write personal information in your scenes</strong>.',
        fr: 'Pendant cette phase de démonstration gratuite, le prestataire peut utiliser ces contenus pour améliorer ses services, et ils peuvent être lus par ses relecteurs : <strong>n’écris jamais d’informations personnelles dans tes scènes</strong>.',
        ar: 'خلال مرحلة العرض التجريبي المجانية هذه، قد يستخدم المزوّد هذا المحتوى لتحسين خدماته، وقد يطّلع عليه مراجعوه: <strong>لا تكتب أبدًا معلومات شخصية في مشاهدك</strong>.',
      }[i18n.lang()]
    : {
        en: 'It is not allowed to use them to train its models. It may keep them for a limited time to detect abuse.',
        fr: 'Il n’est pas autorisé à les utiliser pour entraîner ses modèles. Il peut les garder une durée limitée pour détecter les abus.',
        ar: 'لا يُسمح له باستخدامها لتدريب نماذجه. وقد يحتفظ بها مدة محدودة لكشف إساءة الاستخدام.',
      }[i18n.lang()];
  return html.split('{training}').join(training).split('{publisher}').join(publisher).split('{contact}').join(contact)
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
