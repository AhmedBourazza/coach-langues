import { SiteLang } from '../../core/i18n';

/**
 * Textes légaux en anglais, français et arabe. Le HTML est écrit ici (aucune donnée utilisateur) ;
 * les valeurs de configuration ({publisher}, {contact}…) sont échappées avant d'être insérées.
 */
export interface LegalDoc {
  title: string;
  version: string;
  tldrTitle: string;
  tldr: string[];
  sections: { h: string; html: string }[];
}

const VERSION = { en: 'Version of 6 December 2026', fr: 'Version du 6 décembre 2026', ar: 'نسخة 6 ديسمبر 2026' };

export const PRIVACY: Record<SiteLang, LegalDoc> = {
  en: {
    title: 'Privacy', version: VERSION.en, tldrTitle: 'In short',
    tldr: [
      'We only keep what you need to practise: your account, your scenes, your notebook.',
      '<strong>Your scene partners are an artificial intelligence.</strong> Your messages and voice go through a technical provider, only to produce the answer.',
      'We never store your voice: only the transcript goes into your script.',
      'No advertising, no data selling, no ad trackers.',
      'You can <a href="/profil">download or delete all your data</a> at any time.',
    ],
    sections: [
      { h: '1. Who is responsible for your data?', html: '<p>The data controller is <strong>{publisher}</strong> (see the <a href="/mentions-legales">legal notice</a>). For any question or request: {contact}.</p>' },
      { h: '2. What data, and why?', html: `<div class="table-wrap"><table>
        <thead><tr><th>Data</th><th>Why</th><th>Legal basis (GDPR art. 6)</th></tr></thead><tbody>
        <tr><td><strong>Account</strong>: email, first name, password (hashed, never readable)</td><td>Log you in, secure your account</td><td>Performance of the contract</td></tr>
        <tr><td><strong>Sign-in with Google</strong> (optional): your Google account identifier, email and name, sent by Google when you choose “Continue with Google”. We never receive your Google password.</td><td>Log you in without a password</td><td>Performance of the contract</td></tr>
        <tr><td><strong>Profile</strong>: languages, level, goal</td><td>Adapt scenes to your level</td><td>Performance of the contract</td></tr>
        <tr><td><strong>Scenes</strong>: written messages, call transcripts, corrections, reviews, scores, word notebook</td><td>Run the scenes, show your progress</td><td>Performance of the contract</td></tr>
        <tr><td><strong>Voice</strong>: the sound of your dictation or call</td><td>Transcribe what you say and let your partner answer, live</td><td>Performance of the contract, at your request</td></tr>
        <tr><td><strong>Technical</strong>: IP address, login dates, usage counters, failed login attempts</td><td>Security, abuse prevention, free-plan limits</td><td>Legitimate interest</td></tr>
        </tbody></table></div>
        <p class="muted">Avoid sharing sensitive information (health, opinions, bank details…) in your scenes: it isn’t needed to practise.</p>` },
      { h: '3. A partner played by an artificial intelligence', html: '<p>Scene characters, corrections, reviews and translations are <strong>generated automatically by an artificial intelligence</strong>. They may contain mistakes.</p><p>Scores and corrections are only practice hints: no decision with legal or similarly significant effects is made automatically (GDPR art. 22).</p>' },
      { h: '4. Who receives your data?', html: '<p>Nobody buys it: we never sell or rent any data. Only our technical providers (processors) access it, solely to run the service and on our instructions:</p><ul><li><strong>The host</strong> of the website and database{host}.</li><li><strong>The language and voice model provider</strong>, which receives the text of your lines, the sound of your voice during dictation or a call, and the scene context, to produce the answer. {training}</li><li><strong>The speech transcription provider</strong>, which only receives the sound of your dictation, to turn it into text.</li><li><strong>The email delivery provider</strong> (Brevo, France), which receives your email address and first name, only to send you the link that confirms your address.</li></ul><p>We may also have to answer a request from an authority, as provided by law.</p>' },
      { h: '5. Transfers outside the European Union', html: '<p>The language and voice model provider and the speech transcription provider are based in the <strong>United States</strong>. These transfers rely on the European Commission’s adequacy decision of 10 July 2023 (“Data Privacy Framework”) and, failing that, on the Commission’s standard contractual clauses. You can ask us for a copy.</p>' },
      { h: '6. How long?', html: `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Retention</th></tr></thead><tbody>
        <tr><td>Account, profile, scenes, notebook</td><td>Until you delete your account. After <strong>{years}</strong> without activity, the account and all its content are deleted automatically.</td></tr>
        <tr><td>Sound of your voice</td><td>Never stored by us (processed live)</td></tr>
        <tr><td>Failed login attempts</td><td>15 minutes, erased by the next day at the latest</td></tr>
        <tr><td>Server technical logs</td><td>12 months at most</td></tr></tbody></table></div>` },
      { h: '7. What is stored on your device', html: '<p>Réplique uses <strong>no advertising cookies and no audience measurement tools</strong>. Your browser only keeps, in its local storage:</p><ul><li>your login token (valid 7 days, erased when you log out);</li><li>your settings: site language, theme, auto-read, consent given before your first call.</li></ul><p>These are strictly necessary for the service you ask for: they don’t require consent (ePrivacy rules, art. 82 of the French Data Protection Act).</p>' },
      { h: '8. Security', html: '<p>Encrypted connection (HTTPS), hashed passwords, restricted data access, protection against repeated login attempts and a check on every access: each person only sees their own scenes.</p>' },
      { h: '9. Your rights', html: '<p>At any time you can:</p><ul><li><strong>access</strong> your data and <strong>get it back</strong> in a reusable format (“Download my data” in your <a href="/profil">profile</a>);</li><li><strong>correct</strong> it (profile page);</li><li><strong>erase</strong> it by deleting your account (<a href="/profil">profile</a>);</li><li><strong>object</strong> to processing or ask for it to be <strong>restricted</strong>;</li><li>set <strong>instructions</strong> on what happens to your data after your death.</li></ul><p>Write to us at {contact}: we answer within one month. If you think your rights are not respected, you can file a complaint with the <a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a> (French data protection authority).</p>' },
      { h: '10. Minimum age', html: '<p>Réplique is for people aged <strong>15 or older</strong>.</p>' },
      { h: '11. Changes', html: '<p>If this policy changes significantly, we will let you know in the app before the new version applies.</p>' },
    ],
  },
  fr: {
    title: 'Confidentialité', version: VERSION.fr, tldrTitle: 'En bref',
    tldr: [
      'On ne garde que ce qu’il faut pour te faire pratiquer : ton compte, tes scènes, ton carnet.',
      '<strong>Tes partenaires de scène sont une intelligence artificielle.</strong> Tes messages et ta voix passent par un prestataire technique, uniquement pour produire la réponse.',
      'Ta voix n’est jamais enregistrée chez nous : seule la transcription rejoint ton script.',
      'Ni publicité, ni revente, ni traceur publicitaire.',
      'Tu peux <a href="/profil">télécharger ou supprimer toutes tes données</a> quand tu veux.',
    ],
    sections: [
      { h: '1. Qui est responsable de tes données ?', html: '<p>Le responsable du traitement est <strong>{publisher}</strong> (voir les <a href="/mentions-legales">mentions légales</a>). Pour toute question ou demande : {contact}.</p>' },
      { h: '2. Quelles données, et pourquoi ?', html: `<div class="table-wrap"><table>
        <thead><tr><th>Données</th><th>Pourquoi</th><th>Base légale (RGPD art. 6)</th></tr></thead><tbody>
        <tr><td><strong>Compte</strong> : e-mail, prénom, mot de passe (haché, jamais lisible)</td><td>Te connecter, sécuriser ton compte</td><td>Exécution du contrat</td></tr>
        <tr><td><strong>Connexion avec Google</strong> (facultative) : identifiant de ton compte Google, e-mail et nom, transmis par Google quand tu choisis « Continuer avec Google ». Nous ne recevons jamais ton mot de passe Google.</td><td>Te connecter sans mot de passe</td><td>Exécution du contrat</td></tr>
        <tr><td><strong>Profil</strong> : langues, niveau, objectif</td><td>Adapter les scènes à ton niveau</td><td>Exécution du contrat</td></tr>
        <tr><td><strong>Scènes</strong> : messages écrits, transcriptions des appels, corrections, critiques, scores, carnet de vocabulaire</td><td>Faire fonctionner les scènes, te montrer tes progrès</td><td>Exécution du contrat</td></tr>
        <tr><td><strong>Voix</strong> : le son de ta dictée ou de ton appel</td><td>Transcrire ce que tu dis et faire répondre ton partenaire, en direct</td><td>Exécution du contrat, à ta demande</td></tr>
        <tr><td><strong>Technique</strong> : adresse IP, dates de connexion, compteurs d’utilisation, tentatives de connexion échouées</td><td>Sécurité, lutte contre les abus, limites de l’offre gratuite</td><td>Intérêt légitime</td></tr>
        </tbody></table></div>
        <p class="muted">Évite de partager dans tes scènes des informations sensibles (santé, opinions, coordonnées bancaires…) : elles ne sont pas nécessaires pour pratiquer.</p>` },
      { h: '3. Un partenaire joué par une intelligence artificielle', html: '<p>Les personnages des scènes, les corrections, les critiques et les traductions sont <strong>générés automatiquement par une intelligence artificielle</strong>. Ils peuvent contenir des erreurs.</p><p>Les scores et corrections sont de simples indications pour t’entraîner : aucune décision ayant un effet juridique ou important pour toi n’est prise automatiquement (RGPD art. 22).</p>' },
      { h: '4. Qui reçoit tes données ?', html: '<p>Personne ne les achète : nous ne vendons ni ne louons aucune donnée. Seuls nos prestataires techniques (sous-traitants) y accèdent, uniquement pour faire fonctionner le service et selon nos instructions :</p><ul><li><strong>L’hébergeur</strong> du site et de la base de données{host}.</li><li><strong>Le prestataire de modèles de langage et de voix</strong>, qui reçoit le texte de tes répliques, le son de ta voix pendant une dictée ou un appel, et le contexte de la scène, pour produire la réponse. {training}</li><li><strong>Le prestataire de transcription vocale</strong>, qui reçoit uniquement le son de ta dictée, pour le transformer en texte.</li><li><strong>Le prestataire d’envoi d’emails</strong> (Brevo, France), qui reçoit ton adresse email et ton prénom, uniquement pour t’envoyer le lien de confirmation de ton adresse.</li></ul><p>Nous pouvons aussi devoir répondre à une demande d’une autorité, dans le cadre prévu par la loi.</p>' },
      { h: '5. Transferts hors de l’Union européenne', html: '<p>Le prestataire de modèles de langage et de voix et le prestataire de transcription vocale sont établis aux <strong>États-Unis</strong>. Ces transferts sont encadrés par la décision d’adéquation de la Commission européenne du 10 juillet 2023 (« Data Privacy Framework ») et, à défaut, par les clauses contractuelles types de la Commission. Tu peux nous en demander une copie.</p>' },
      { h: '6. Combien de temps ?', html: `<div class="table-wrap"><table><thead><tr><th>Données</th><th>Durée</th></tr></thead><tbody>
        <tr><td>Compte, profil, scènes, carnet</td><td>Jusqu’à la suppression de ton compte. Sans activité pendant <strong>{years}</strong>, le compte et tout son contenu sont supprimés automatiquement.</td></tr>
        <tr><td>Son de ta voix</td><td>Jamais conservé par nous (traité en direct)</td></tr>
        <tr><td>Tentatives de connexion échouées</td><td>15 minutes, effacées au plus tard le lendemain</td></tr>
        <tr><td>Journaux techniques du serveur</td><td>12 mois au plus</td></tr></tbody></table></div>` },
      { h: '7. Ce qui est stocké sur ton appareil', html: '<p>Réplique n’utilise <strong>aucun cookie publicitaire ni outil de mesure d’audience</strong>. Ton navigateur garde seulement, dans son stockage local :</p><ul><li>ton jeton de connexion (valable 7 jours, effacé quand tu te déconnectes) ;</li><li>tes réglages : langue du site, thème, lecture automatique, accord donné avant ton premier appel.</li></ul><p>Ces éléments sont strictement nécessaires au service que tu demandes : ils ne nécessitent pas de consentement (article 82 de la loi Informatique et Libertés).</p>' },
      { h: '8. Sécurité', html: '<p>Connexion chiffrée (HTTPS), mots de passe hachés, accès limité aux données, protection contre les tentatives de connexion répétées et contrôle de chaque accès : chacun ne voit que ses propres scènes.</p>' },
      { h: '9. Tes droits', html: '<p>Tu peux à tout moment :</p><ul><li><strong>accéder</strong> à tes données et les <strong>récupérer</strong> dans un format réutilisable (« Télécharger mes données » dans ton <a href="/profil">profil</a>) ;</li><li>les <strong>corriger</strong> (page profil) ;</li><li>les <strong>effacer</strong> en supprimant ton compte (<a href="/profil">profil</a>) ;</li><li>t’<strong>opposer</strong> à un traitement ou en demander la <strong>limitation</strong> ;</li><li>définir des <strong>directives</strong> sur le sort de tes données après ton décès.</li></ul><p>Écris-nous à {contact} : nous répondons sous un mois. Si tu estimes que tes droits ne sont pas respectés, tu peux adresser une réclamation à la <a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.</p>' },
      { h: '10. Âge minimum', html: '<p>Réplique est réservé aux personnes de <strong>15 ans ou plus</strong>.</p>' },
      { h: '11. Modifications', html: '<p>Si cette politique change de façon importante, nous te préviendrons dans l’application avant que la nouvelle version s’applique.</p>' },
    ],
  },
  ar: {
    title: 'الخصوصية', version: VERSION.ar, tldrTitle: 'باختصار',
    tldr: [
      'لا نحتفظ إلا بما يلزم لتتدرّب: حسابك ومشاهدك ودفترك.',
      '<strong>شركاؤك في المشاهد ذكاءٌ اصطناعي.</strong> تمرّ رسائلك وصوتك عبر مزوّد تقني، فقط لإنتاج الرد.',
      'لا نسجّل صوتك أبدًا: يُضاف النص المكتوب فقط إلى نصّك.',
      'لا إعلانات، ولا بيع للبيانات، ولا أدوات تتبّع إعلانية.',
      'يمكنك <a href="/profil">تنزيل كل بياناتك أو حذفها</a> متى شئت.',
    ],
    sections: [
      { h: '1. من المسؤول عن بياناتك؟', html: '<p>المسؤول عن المعالجة هو <strong>{publisher}</strong> (انظر <a href="/mentions-legales">الإشعار القانوني</a>). لأي سؤال أو طلب: {contact}.</p>' },
      { h: '2. ما البيانات، ولماذا؟', html: `<div class="table-wrap"><table>
        <thead><tr><th>البيانات</th><th>السبب</th><th>الأساس القانوني (المادة 6 من اللائحة العامة لحماية البيانات)</th></tr></thead><tbody>
        <tr><td><strong>الحساب</strong>: البريد الإلكتروني، الاسم الأول، كلمة المرور (مشفّرة بالتجزئة، غير مقروءة أبدًا)</td><td>تسجيل دخولك وتأمين حسابك</td><td>تنفيذ العقد</td></tr>
        <tr><td><strong>الملف الشخصي</strong>: اللغات، المستوى، الهدف</td><td>تكييف المشاهد مع مستواك</td><td>تنفيذ العقد</td></tr>
        <tr><td><strong>المشاهد</strong>: الرسائل المكتوبة، نصوص المكالمات، التصحيحات، التقييمات، النتائج، دفتر المفردات</td><td>تشغيل المشاهد وإظهار تقدّمك</td><td>تنفيذ العقد</td></tr>
        <tr><td><strong>الصوت</strong>: صوت إملائك أو مكالمتك</td><td>تفريغ ما تقوله نصيًا وتمكين شريكك من الرد مباشرة</td><td>تنفيذ العقد، بناءً على طلبك</td></tr>
        <tr><td><strong>بيانات تقنية</strong>: عنوان IP، تواريخ الدخول، عدّادات الاستخدام، محاولات الدخول الفاشلة</td><td>الأمان، ومكافحة إساءة الاستخدام، وحدود الخطة المجانية</td><td>المصلحة المشروعة</td></tr>
        </tbody></table></div>
        <p class="muted">تجنّب مشاركة معلومات حساسة (الصحة، الآراء، البيانات البنكية…) في مشاهدك: فهي غير ضرورية للتدرّب.</p>` },
      { h: '3. شريك يؤدي دورَه ذكاءٌ اصطناعي', html: '<p>شخصيات المشاهد والتصحيحات والتقييمات والترجمات <strong>يُنتجها ذكاءٌ اصطناعي تلقائيًا</strong>. وقد تحتوي على أخطاء.</p><p>النتائج والتصحيحات مجرد مؤشرات للتدرّب: لا يُتخذ تلقائيًا أي قرار له أثر قانوني أو أثر مهم عليك (المادة 22).</p>' },
      { h: '4. من يتلقى بياناتك؟', html: '<p>لا أحد يشتريها: نحن لا نبيع أي بيانات ولا نؤجرها. لا يصل إليها إلا مزوّدونا التقنيون (المعالِجون)، لتشغيل الخدمة فقط ووفق تعليماتنا:</p><ul><li><strong>مستضيف</strong> الموقع وقاعدة البيانات{host}.</li><li><strong>مزوّد نماذج اللغة والصوت</strong>، الذي يتلقى نص جملك وصوتك أثناء الإملاء أو المكالمة وسياق المشهد، لإنتاج الرد. {training}</li><li><strong>مزوّد إرسال البريد الإلكتروني</strong> (Brevo، فرنسا)، الذي يتلقى بريدك الإلكتروني واسمك الأول، فقط لإرسال رابط تأكيد عنوانك.</li></ul><p>وقد نضطر أيضًا إلى الرد على طلب من جهة رسمية، في الإطار الذي يحدده القانون.</p>' },
      { h: '5. النقل خارج الاتحاد الأوروبي', html: '<p>مزوّد نماذج اللغة والصوت مقيم في <strong>الولايات المتحدة</strong>. يستند هذا النقل إلى قرار الكفاية الصادر عن المفوضية الأوروبية في 10 يوليو 2023 («إطار خصوصية البيانات»)، وإلا فإلى البنود التعاقدية النموذجية للمفوضية. يمكنك أن تطلب منا نسخة منها.</p>' },
      { h: '6. إلى متى؟', html: `<div class="table-wrap"><table><thead><tr><th>البيانات</th><th>المدة</th></tr></thead><tbody>
        <tr><td>الحساب، الملف الشخصي، المشاهد، الدفتر</td><td>إلى أن تحذف حسابك. بعد <strong>{years}</strong> دون نشاط، يُحذف الحساب وكل محتواه تلقائيًا.</td></tr>
        <tr><td>صوتك</td><td>لا نحتفظ به أبدًا (يُعالَج مباشرة)</td></tr>
        <tr><td>محاولات الدخول الفاشلة</td><td>15 دقيقة، وتُمحى في اليوم التالي على أقصى تقدير</td></tr>
        <tr><td>السجلات التقنية للخادم</td><td>12 شهرًا كحد أقصى</td></tr></tbody></table></div>` },
      { h: '7. ما يُخزَّن على جهازك', html: '<p>لا يستخدم Réplique <strong>أي ملفات تعريف ارتباط إعلانية ولا أدوات لقياس الجمهور</strong>. يحتفظ متصفحك فقط، في تخزينه المحلي، بما يلي:</p><ul><li>رمز تسجيل دخولك (صالح 7 أيام، ويُمحى عند تسجيل الخروج)؛</li><li>إعداداتك: لغة الموقع، المظهر، القراءة التلقائية، الموافقة المقدَّمة قبل مكالمتك الأولى.</li></ul><p>هذه العناصر ضرورية تمامًا للخدمة التي تطلبها: فلا تتطلب موافقة (المادة 82 من القانون الفرنسي للمعلوماتية والحريات).</p>' },
      { h: '8. الأمان', html: '<p>اتصال مشفّر (HTTPS)، وكلمات مرور مشفّرة بالتجزئة، ووصول محدود إلى البيانات، وحماية من محاولات الدخول المتكررة، والتحقق من كل وصول: لا يرى كل شخص إلا مشاهده.</p>' },
      { h: '9. حقوقك', html: '<p>يمكنك في أي وقت:</p><ul><li><strong>الاطلاع</strong> على بياناتك و<strong>استرجاعها</strong> بصيغة قابلة لإعادة الاستخدام («تنزيل بياناتي» في <a href="/profil">ملفك الشخصي</a>)؛</li><li><strong>تصحيحها</strong> (صفحة الملف الشخصي)؛</li><li><strong>محوها</strong> بحذف حسابك (<a href="/profil">الملف الشخصي</a>)؛</li><li><strong>الاعتراض</strong> على معالجة أو طلب <strong>تقييدها</strong>؛</li><li>تحديد <strong>توجيهات</strong> بشأن مصير بياناتك بعد وفاتك.</li></ul><p>راسلنا على {contact}: نرد خلال شهر. وإذا رأيت أن حقوقك لا تُحترم، يمكنك تقديم شكوى إلى <a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a> (الهيئة الفرنسية لحماية البيانات).</p>' },
      { h: '10. الحد الأدنى للسن', html: '<p>Réplique مخصص للأشخاص الذين تبلغ أعمارهم <strong>15 عامًا أو أكثر</strong>.</p>' },
      { h: '11. التعديلات', html: '<p>إذا تغيرت هذه السياسة تغييرًا مهمًا، فسنُعلمك داخل التطبيق قبل سريان النسخة الجديدة.</p>' },
    ],
  },
};

export const TERMS: Record<SiteLang, LegalDoc> = {
  en: {
    title: 'Terms of use', version: VERSION.en, tldrTitle: 'In short',
    tldr: [
      'Réplique helps you practise a language with partners played by an <strong>artificial intelligence</strong>.',
      'You must be <strong>15 or older</strong>.',
      'Answers and corrections may contain mistakes: it’s practice, not a certified course.',
      'No illegal or hateful content, and no sensitive data in your scenes.',
      'You can delete your account at any time.',
    ],
    sections: [
      { h: '1. Purpose', html: '<p>These terms govern the use of Réplique, an online service for practising speaking and writing in a foreign language, published by {publisher} (see the <a href="/mentions-legales">legal notice</a>). Creating an account means you accept these terms.</p>' },
      { h: '2. Your account', html: '<ul><li>You must be at least 15 and give a valid email address.</li><li>Your password is personal: keep it secret. Tell us if you think your account was used without you.</li><li>One account per person.</li></ul>' },
      { h: '3. What Réplique is (and isn’t)', html: '<p>Characters, answers, corrections, reviews, translations and scores are <strong>generated automatically by an artificial intelligence</strong>. They may be inaccurate or incomplete. They are for practice: they replace neither a teacher, nor an official certification, nor professional advice (medical, legal, financial…), even in a scene set at the doctor’s or the bank.</p>' },
      { h: '4. Free plan', html: '<p>The free plan includes a limited number of scenes and call minutes per day, shown in the app. These limits may change; any unfavourable change will be announced in advance.</p>' },
      { h: '5. Fair use', html: '<p>It is forbidden to:</p><ul><li>write or say illegal, hateful, violent or harassing content, or sexual content involving minors;</li><li>share other people’s personal data, or your own sensitive data (health, opinions, bank details…);</li><li>try to bypass the limits, divert the partner from its role, access other users’ data or disrupt the service (attacks, bots, automated scraping);</li><li>use Réplique to produce content meant to deceive or harm others.</li></ul>' },
      { h: '6. Your content', html: '<p>What you write or say belongs to you. You only allow us to process it to run the service (answers, corrections, script, notebook), as described in the <a href="/confidentialite">privacy policy</a>. You may freely reuse the answers you get for your learning.</p><p>The Réplique name, logo, texts and design are protected: don’t reproduce them without permission.</p>' },
      { h: '7. Availability and liability', html: '<p>We do our best to keep Réplique running well, but cannot guarantee it will never be interrupted (maintenance, a provider outage). We cannot be held liable for a decision you make based on a generated answer. Nothing in these terms limits the rights the law grants you as a consumer.</p>' },
      { h: '8. Suspension and termination', html: '<p>You can delete your account at any time from your <a href="/profil">profile</a>. In case of a serious breach of these terms, we may suspend or delete an account, after informing you except in an emergency (security, clearly illegal content). An account inactive for 2 years is deleted automatically.</p>' },
      { h: '9. Changes', html: '<p>If these terms change significantly, we will notify you in the app before they take effect. You can then accept them or delete your account.</p>' },
      { h: '10. Disputes', html: '<p>These terms are governed by French law. If something goes wrong, write to us first at {contact}: we will look for an amicable solution. Otherwise, the dispute will be brought before the competent courts. Before a paid plan opens, a consumer mediator will be named here.</p>' },
    ],
  },
  fr: {
    title: 'Conditions d’utilisation', version: VERSION.fr, tldrTitle: 'En bref',
    tldr: [
      'Réplique t’aide à pratiquer une langue avec des partenaires joués par une <strong>intelligence artificielle</strong>.',
      'Il faut avoir <strong>15 ans ou plus</strong>.',
      'Les réponses et corrections peuvent contenir des erreurs : c’est un entraînement, pas un cours certifié.',
      'Pas de contenu illégal, haineux ou de données sensibles dans tes scènes.',
      'Tu peux supprimer ton compte à tout moment.',
    ],
    sections: [
      { h: '1. Objet', html: '<p>Ces conditions encadrent l’utilisation de Réplique, service en ligne d’entraînement à l’oral et à l’écrit dans une langue étrangère, édité par {publisher} (voir les <a href="/mentions-legales">mentions légales</a>). Créer un compte vaut acceptation de ces conditions.</p>' },
      { h: '2. Ton compte', html: '<ul><li>Tu dois avoir au moins 15 ans et donner une adresse e-mail valide.</li><li>Ton mot de passe est personnel : garde-le secret. Préviens-nous si tu penses que ton compte a été utilisé sans toi.</li><li>Un compte correspond à une seule personne.</li></ul>' },
      { h: '3. Ce qu’est Réplique (et ce qu’il n’est pas)', html: '<p>Les personnages, réponses, corrections, critiques, traductions et scores sont <strong>générés automatiquement par une intelligence artificielle</strong>. Ils peuvent être inexacts ou incomplets. Ils servent à t’entraîner : ils ne remplacent ni un enseignant, ni une certification officielle, ni un conseil professionnel (médical, juridique, financier…), même dans une scène qui se passe chez le médecin ou à la banque.</p>' },
      { h: '4. Offre gratuite', html: '<p>L’offre gratuite comprend un nombre limité de scènes et de minutes d’appel par jour, affiché dans l’application. Ces limites peuvent évoluer ; tout changement défavorable te sera annoncé à l’avance.</p>' },
      { h: '5. Bon usage', html: '<p>Il est interdit :</p><ul><li>d’écrire ou de dire des contenus illégaux, haineux, violents, harcelants ou à caractère sexuel impliquant des mineurs ;</li><li>de partager des données personnelles d’autres personnes, ou tes données sensibles (santé, opinions, coordonnées bancaires…) ;</li><li>de chercher à contourner les limites, à détourner le partenaire de son rôle, à accéder aux données d’autres utilisateurs ou à perturber le service (attaques, robots, extraction automatisée) ;</li><li>d’utiliser Réplique pour produire du contenu destiné à tromper ou nuire à autrui.</li></ul>' },
      { h: '6. Ton contenu', html: '<p>Ce que tu écris ou dis t’appartient. Tu nous autorises seulement à le traiter pour faire fonctionner le service (réponses, corrections, script, carnet), comme décrit dans la <a href="/confidentialite">politique de confidentialité</a>. Tu peux librement réutiliser les réponses obtenues pour ton apprentissage.</p><p>Le nom Réplique, le logo, les textes et le design du site sont protégés : ne les reproduis pas sans autorisation.</p>' },
      { h: '7. Disponibilité et responsabilité', html: '<p>Nous faisons de notre mieux pour que Réplique fonctionne bien, sans pouvoir garantir l’absence d’interruptions (maintenance, panne d’un prestataire). Notre responsabilité ne peut pas être engagée pour une décision que tu prendrais sur la base d’une réponse générée. Rien dans ces conditions ne limite les droits que la loi te garantit en tant que consommateur.</p>' },
      { h: '8. Suspension et fin', html: '<p>Tu peux supprimer ton compte à tout moment depuis ton <a href="/profil">profil</a>. En cas de manquement grave à ces conditions, nous pouvons suspendre ou supprimer un compte, après t’en avoir informé sauf urgence (sécurité, contenu manifestement illégal). Un compte inactif pendant 2 ans est supprimé automatiquement.</p>' },
      { h: '9. Modifications', html: '<p>Si ces conditions changent de façon importante, nous te préviendrons dans l’application avant leur entrée en vigueur. Tu pourras alors les accepter ou supprimer ton compte.</p>' },
      { h: '10. Litiges', html: '<p>Ces conditions sont soumises au droit français. En cas de souci, écris-nous d’abord à {contact} : nous chercherons une solution amiable. À défaut, le litige sera porté devant les tribunaux compétents. Avant l’ouverture d’une offre payante, un médiateur de la consommation sera indiqué ici.</p>' },
    ],
  },
  ar: {
    title: 'شروط الاستخدام', version: VERSION.ar, tldrTitle: 'باختصار',
    tldr: [
      'يساعدك Réplique على التدرّب على لغة مع شركاء يؤدي أدوارَهم <strong>ذكاءٌ اصطناعي</strong>.',
      'يجب أن يكون عمرك <strong>15 عامًا أو أكثر</strong>.',
      'قد تحتوي الردود والتصحيحات على أخطاء: إنه تدريب، وليس دورة معتمدة.',
      'لا محتوى غير قانوني أو يحض على الكراهية، ولا بيانات حساسة في مشاهدك.',
      'يمكنك حذف حسابك في أي وقت.',
    ],
    sections: [
      { h: '1. الغرض', html: '<p>تنظّم هذه الشروط استخدام Réplique، وهي خدمة إلكترونية للتدرّب على التحدث والكتابة بلغة أجنبية، ينشرها {publisher} (انظر <a href="/mentions-legales">الإشعار القانوني</a>). إنشاء حساب يعني قبولك هذه الشروط.</p>' },
      { h: '2. حسابك', html: '<ul><li>يجب أن يكون عمرك 15 عامًا على الأقل وأن تقدّم بريدًا إلكترونيًا صالحًا.</li><li>كلمة مرورك شخصية: احفظها سرًا. أخبرنا إذا ظننت أن حسابك استُخدم دونك.</li><li>حساب واحد لكل شخص.</li></ul>' },
      { h: '3. ما هو Réplique (وما ليس هو)', html: '<p>الشخصيات والردود والتصحيحات والتقييمات والترجمات والنتائج <strong>يُنتجها ذكاءٌ اصطناعي تلقائيًا</strong>. وقد تكون غير دقيقة أو ناقصة. إنها للتدرّب: لا تحل محل معلّم ولا شهادة رسمية ولا استشارة مهنية (طبية أو قانونية أو مالية…)، حتى في مشهد يدور عند الطبيب أو في البنك.</p>' },
      { h: '4. الخطة المجانية', html: '<p>تشمل الخطة المجانية عددًا محدودًا من المشاهد ودقائق الاتصال يوميًا، كما هو معروض في التطبيق. قد تتغير هذه الحدود؛ وسيُعلَن لك مسبقًا عن أي تغيير غير مواتٍ.</p>' },
      { h: '5. الاستخدام السليم', html: '<p>يُمنع:</p><ul><li>كتابة أو قول محتوى غير قانوني أو يحض على الكراهية أو عنيف أو تحرّشي، أو محتوى جنسي يتعلق بقاصرين؛</li><li>مشاركة البيانات الشخصية لأشخاص آخرين، أو بياناتك الحساسة (الصحة، الآراء، البيانات البنكية…)؛</li><li>محاولة تجاوز الحدود، أو تحويل الشريك عن دوره، أو الوصول إلى بيانات مستخدمين آخرين، أو تعطيل الخدمة (هجمات، روبوتات، استخراج آلي)؛</li><li>استخدام Réplique لإنتاج محتوى يهدف إلى خداع الآخرين أو الإضرار بهم.</li></ul>' },
      { h: '6. محتواك', html: '<p>ما تكتبه أو تقوله ملكٌ لك. أنت تسمح لنا فقط بمعالجته لتشغيل الخدمة (الردود، التصحيحات، النص، الدفتر)، كما هو موضح في <a href="/confidentialite">سياسة الخصوصية</a>. يمكنك إعادة استخدام الردود التي تحصل عليها بحرية في تعلّمك.</p><p>اسم Réplique وشعاره ونصوصه وتصميمه محمية: لا تنسخها دون إذن.</p>' },
      { h: '7. التوفر والمسؤولية', html: '<p>نبذل قصارى جهدنا ليعمل Réplique جيدًا، دون أن نضمن عدم انقطاعه (صيانة، عطل لدى مزوّد). لا يمكن تحميلنا المسؤولية عن قرار تتخذه بناءً على رد مُنتَج آليًا. ولا شيء في هذه الشروط يحدّ من الحقوق التي يكفلها لك القانون بصفتك مستهلكًا.</p>' },
      { h: '8. التعليق والإنهاء', html: '<p>يمكنك حذف حسابك في أي وقت من <a href="/profil">ملفك الشخصي</a>. وفي حال الإخلال الجسيم بهذه الشروط، يمكننا تعليق حساب أو حذفه بعد إعلامك، إلا في حالة الطوارئ (الأمان، محتوى غير قانوني بشكل واضح). ويُحذف تلقائيًا أي حساب غير نشط لمدة عامين.</p>' },
      { h: '9. التعديلات', html: '<p>إذا تغيرت هذه الشروط تغييرًا مهمًا، فسنُعلمك داخل التطبيق قبل سريانها. ويمكنك حينها قبولها أو حذف حسابك.</p>' },
      { h: '10. النزاعات', html: '<p>تخضع هذه الشروط للقانون الفرنسي. إذا واجهت مشكلة، راسلنا أولًا على {contact}: سنبحث عن حل ودي. وإلا يُعرض النزاع على المحاكم المختصة. وقبل إطلاق خطة مدفوعة، سيُذكر هنا وسيط للمستهلكين.</p>' },
    ],
  },
};

/** Libellés de la page des mentions légales. */
export const NOTICE: Record<SiteLang, {
  title: string; eyebrow: string; publisher: string; name: string; status: string; address: string; siret: string;
  contact: string; director: string; host: string; phone: string; anonymous: string; todo: string;
  aiTitle: string; ai: string; ipTitle: string; ip: string; reportTitle: string; report: string;
}> = {
  en: {
    title: 'Legal notice', eyebrow: 'Legal information', publisher: 'Publisher', name: 'Name', status: 'Status',
    address: 'Address', siret: 'SIRET', contact: 'Contact', director: 'Publication director', host: 'Host', phone: 'Phone',
    anonymous: 'Réplique is published by a private individual, on a non-professional basis. As allowed by French law (LCEN, art. 6), their identity and address have been given to the host, which keeps them available to the authorities.',
    todo: '[to be completed]',
    aiTitle: 'Artificial intelligence', ai: 'Scene partners, corrections and reviews are generated by an artificial intelligence (EU AI Act, art. 50). They may contain mistakes.',
    ipTitle: 'Intellectual property', ip: 'The Réplique name, logo, texts, design and illustrations are protected. Any reproduction without permission is forbidden.',
    reportTitle: 'Report content or a problem', report: 'Write to the contact address above. For your personal data, see the <a href="/confidentialite">privacy policy</a>.',
  },
  fr: {
    title: 'Mentions légales', eyebrow: 'Informations légales', publisher: 'Éditeur', name: 'Nom', status: 'Statut',
    address: 'Adresse', siret: 'SIRET', contact: 'Contact', director: 'Directeur de la publication', host: 'Hébergeur', phone: 'Téléphone',
    anonymous: 'Réplique est édité par un particulier, à titre non professionnel. Conformément à la loi (LCEN, art. 6), son identité et son adresse ont été communiquées à l’hébergeur, qui les tient à la disposition des autorités.',
    todo: '[à renseigner]',
    aiTitle: 'Intelligence artificielle', ai: 'Les partenaires de scène, corrections et critiques sont générés par une intelligence artificielle (règlement européen sur l’IA, art. 50). Ils peuvent contenir des erreurs.',
    ipTitle: 'Propriété intellectuelle', ip: 'Le nom Réplique, le logo, les textes, le design et les illustrations du site sont protégés. Toute reproduction sans autorisation est interdite.',
    reportTitle: 'Signaler un contenu ou un problème', report: 'Écris à l’adresse de contact ci-dessus. Pour tes données personnelles, consulte la <a href="/confidentialite">politique de confidentialité</a>.',
  },
  ar: {
    title: 'الإشعار القانوني', eyebrow: 'معلومات قانونية', publisher: 'الناشر', name: 'الاسم', status: 'الصفة',
    address: 'العنوان', siret: 'SIRET', contact: 'التواصل', director: 'مدير النشر', host: 'المستضيف', phone: 'الهاتف',
    anonymous: 'ينشر Réplique شخصٌ عادي بصفة غير مهنية. ووفقًا للقانون الفرنسي (LCEN، المادة 6)، أُبلغت هويته وعنوانه إلى المستضيف الذي يضعها رهن إشارة السلطات.',
    todo: '[يُستكمل لاحقًا]',
    aiTitle: 'الذكاء الاصطناعي', ai: 'شركاء المشاهد والتصحيحات والتقييمات يُنتجها ذكاءٌ اصطناعي (اللائحة الأوروبية للذكاء الاصطناعي، المادة 50). وقد تحتوي على أخطاء.',
    ipTitle: 'الملكية الفكرية', ip: 'اسم Réplique وشعاره ونصوصه وتصميمه ورسومه محمية. يُمنع أي نسخ دون إذن.',
    reportTitle: 'الإبلاغ عن محتوى أو مشكلة', report: 'راسل عنوان التواصل أعلاه. وبخصوص بياناتك الشخصية، راجع <a href="/confidentialite">سياسة الخصوصية</a>.',
  },
};
