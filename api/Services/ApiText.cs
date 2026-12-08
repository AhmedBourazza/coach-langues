using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace CoachLangues.Api.Services;

/// <summary>
/// Traduction des messages renvoyés à l'utilisateur. Le code écrit les messages en français ; ils sont traduits
/// à la sortie selon la langue du site (paramètre « lang », sinon en-tête Accept-Language ; anglais par défaut).
/// </summary>
public static partial class ApiText
{
    public static readonly string[] Supported = ["en", "fr", "ar"];

    // Modèle français ({0} = nombre) → anglais, arabe.
    private static readonly (string Fr, string En, string Ar)[] Entries =
    [
        ("Pour créer un compte, accepte les conditions d'utilisation.", "To create an account, please accept the terms of use.", "لإنشاء حساب، يُرجى قبول شروط الاستخدام."),
        ("Un compte existe déjà avec cet email.", "An account already exists with this email.", "يوجد حساب بهذا البريد الإلكتروني بالفعل."),
        ("Trop de tentatives. Réessaie dans {0} minute(s).", "Too many attempts. Try again in {0} minute(s).", "محاولات كثيرة جدًا. أعد المحاولة بعد {0} دقيقة."),
        ("Email ou mot de passe incorrect.", "Incorrect email or password.", "البريد الإلكتروني أو كلمة المرور غير صحيحة."),
        ("Cette scène est terminée.", "This scene is over.", "انتهى هذا المشهد."),
        ("Tu as utilisé tes {0} minutes d'appel du jour. Continue à l'écrit ou reviens demain.", "You've used your {0} call minutes for today. Keep going in writing or come back tomorrow.", "استخدمت دقائق الاتصال الـ {0} لهذا اليوم. تابع كتابةً أو عُد غدًا."),
        ("La langue à apprendre doit être différente de ta langue maternelle.", "The language you learn must differ from your native language.", "يجب أن تختلف اللغة التي تتعلمها عن لغتك الأم."),
        ("Mot de passe incorrect.", "Incorrect password.", "كلمة المرور غير صحيحة."),
        ("Complète ton profil d'abord.", "Complete your profile first.", "أكمل ملفك الشخصي أولًا."),
        ("Scénario introuvable.", "Scene not found.", "المشهد غير موجود."),
        ("Tu as utilisé tes {0} sessions gratuites du jour. Passe en Premium pour continuer.", "You've used your {0} free scenes for today. Go Premium to keep playing.", "استخدمت مشاهدك المجانية الـ {0} لهذا اليوم. اشترك في Premium للمتابعة."),
        ("Cette session est terminée.", "This scene is over.", "انتهى هذا المشهد."),
        ("Session trop longue : termine-la et démarre-en une nouvelle.", "This scene is too long: end it and start a new one.", "المشهد طويل جدًا: أنهِه وابدأ مشهدًا جديدًا."),
        ("La conversation n'est pas terminée.", "The conversation isn't over yet.", "المحادثة لم تنتهِ بعد."),
        ("Enregistrement vide.", "Empty recording.", "التسجيل فارغ."),
        ("Enregistrement trop long : parle moins de 2 minutes.", "Recording too long: speak for less than 2 minutes.", "التسجيل طويل جدًا: تحدّث أقل من دقيقتين."),
        ("Format audio non pris en charge.", "Unsupported audio format.", "صيغة الصوت غير مدعومة."),
        ("Ce fichier n'est pas un enregistrement audio valide.", "This file is not a valid audio recording.", "هذا الملف ليس تسجيلًا صوتيًا صالحًا."),
        ("La dictée n'est pas disponible dans ce navigateur. Essaie Chrome ou Edge.", "Dictation isn't available in this browser. Try Chrome or Edge.", "الإملاء الصوتي غير متاح في هذا المتصفح. جرّب Chrome أو Edge."),
        ("Le service est très sollicité, réessaie dans un instant.", "The service is busy, try again in a moment.", "الخدمة مزدحمة، أعد المحاولة بعد قليل."),
        ("Le service est indisponible pour le moment.", "The service is unavailable right now.", "الخدمة غير متاحة حاليًا."),
        ("Lien invalide ou expiré. Demande un nouveau lien depuis ton profil.", "Invalid or expired link. Ask for a new link from your profile.", "رابط غير صالح أو منتهي الصلاحية. اطلب رابطًا جديدًا من ملفك الشخصي."),
        ("L'email n'a pas pu être envoyé. Réessaie plus tard.", "The email couldn't be sent. Try again later.", "تعذّر إرسال البريد الإلكتروني. حاول مرة أخرى لاحقًا."),
        ("Ce message ne peut pas être traité. Essaie de reformuler.", "This message can't be processed. Try rephrasing it.", "لا يمكن معالجة هذه الرسالة. حاول إعادة صياغتها."),
        ("Réponse invalide, réessaie.", "Invalid response, try again.", "رد غير صالح، أعد المحاولة."),
        ("Réponse vide, réessaie.", "Empty response, try again.", "رد فارغ، أعد المحاولة."),
        ("Réponse trop longue, réessaie.", "Response too long, try again.", "الرد طويل جدًا، أعد المحاولة."),
        ("Scène introuvable ou terminée.", "Scene not found or already over.", "المشهد غير موجود أو انتهى."),
        ("Le service vocal est indisponible pour le moment.", "The voice service is unavailable right now.", "الخدمة الصوتية غير متاحة حاليًا."),
        ("Le service vocal a fermé la connexion.", "The voice service closed the connection.", "أغلقت الخدمة الصوتية الاتصال."),
        ("Plus assez de crédits aujourd'hui : il en faut {0}. Ils reviennent demain.", "Not enough credits left today: this needs {0}. They come back tomorrow.", "لم يعد لديك رصيد كافٍ اليوم: تحتاج إلى {0}. يتجدد الرصيد غدًا."),
        ("La connexion avec Google n'est pas disponible.", "Google sign-in is not available.", "تسجيل الدخول عبر Google غير متاح."),
        ("Connexion Google refusée. Réessaie.", "Google sign-in was refused. Please try again.", "تم رفض تسجيل الدخول عبر Google. أعد المحاولة."),
        ("Retape l'email du compte pour confirmer.", "Type the account email again to confirm.", "أعد كتابة البريد الإلكتروني للحساب للتأكيد."),
        ("Un appel est déjà en cours sur ce compte. Raccroche-le avant d'en ouvrir un autre.", "A call is already in progress on this account. Hang it up before starting another one.", "توجد مكالمة جارية بالفعل على هذا الحساب. أنهِها قبل بدء مكالمة أخرى."),
        ("Trop de démos créées depuis cette connexion aujourd'hui. Crée un compte gratuit ou reviens demain.", "Too many demos started from this connection today. Create a free account or come back tomorrow.", "تم إنشاء عدد كبير من العروض التجريبية من هذا الاتصال اليوم. أنشئ حسابًا مجانيًا أو عُد غدًا."),
        ("Vérification anti-robot échouée. Recharge la page et réessaie.", "Bot check failed. Reload the page and try again.", "فشل التحقق من أنك لست روبوتًا. أعد تحميل الصفحة وحاول مجددًا."),
        ("La démo a atteint sa limite du jour. Reviens demain !", "The demo has reached its daily limit. Come back tomorrow!", "بلغ العرض التجريبي حدّه اليومي. عُد غدًا!"),
        ("La démo n'est pas disponible.", "The demo isn't available.", "العرض التجريبي غير متاح."),
        ("Tu as joué tes {0} parties du jour. Reviens demain !", "You've played your {0} games for today. Come back tomorrow!", "لعبت جولاتك الـ {0} لهذا اليوم. عُد غدًا!"),
        ("Il faut au moins 4 mots dans ton carnet : joue une scène pour le remplir.", "You need at least 4 words in your notebook: play a scene to fill it.", "تحتاج إلى 4 كلمات على الأقل في دفترك: مثّل مشهدًا لملئه."),
        ("Cette partie est terminée.", "This game is over.", "انتهت هذه الجولة."),
        ("Question introuvable.", "Question not found.", "السؤال غير موجود."),
        ("Réponse vide ou trop longue.", "Empty or too long answer.", "الجواب فارغ أو طويل جدًا."),
        ("Plus d'indice disponible.", "No more hints.", "لا توجد تلميحات أخرى."),
        ("Réponds dans la langue que tu apprends : cette réponse n'a pas été comptée.", "Answer in the language you're learning: this answer wasn't counted.", "أجب باللغة التي تتعلمها: لم تُحتسب هذه الإجابة."),
        ("Écris tout dans la langue que tu apprends, sans mélanger : cette réponse n'a pas été comptée.", "Write everything in the language you're learning, without mixing languages: this answer wasn't counted.", "اكتب كل شيء باللغة التي تتعلمها دون خلط اللغات: لم تُحتسب هذه الإجابة."),
        ("Conversation terminée, mais le bilan n'a pas pu être généré : {0}", "Conversation ended, but the review couldn't be generated: {0}", "انتهت المحادثة، لكن تعذّر إنشاء التقييم: {0}"),
        ("Trop de requêtes. Patiente quelques secondes avant de réessayer.", "Too many requests. Wait a few seconds before trying again.", "طلبات كثيرة جدًا. انتظر بضع ثوانٍ قبل المحاولة مجددًا."),
        ("Une erreur inattendue est survenue. Réessaie dans un instant.", "An unexpected error occurred. Try again in a moment.", "حدث خطأ غير متوقع. أعد المحاولة بعد قليل."),
        ("Requête trop lourde.", "Request too large.", "الطلب كبير جدًا."),
        ("Requête invalide.", "Invalid request.", "طلب غير صالح."),
        ("Ce mot de passe est trop courant ou trop facile à deviner. Choisis-en un autre.", "This password is too common or too easy to guess. Choose another one.", "كلمة المرور هذه شائعة جدًا أو سهلة التخمين. اختر كلمة أخرى."),
        ("Si un compte existe avec cette adresse, un lien pour choisir un nouveau mot de passe vient d'être envoyé. Il est valable 1 heure.", "If an account exists with this address, a link to choose a new password has just been sent. It is valid for 1 hour.", "إذا كان هناك حساب بهذا العنوان، فقد أُرسل للتو رابط لاختيار كلمة مرور جديدة. الرابط صالح لمدة ساعة واحدة."),
        ("Lien invalide, expiré ou déjà utilisé. Demande un nouveau lien.", "Invalid, expired or already used link. Ask for a new link.", "رابط غير صالح أو منتهي الصلاحية أو مستخدم من قبل. اطلب رابطًا جديدًا."),
        ("Ce compte n'a pas de mot de passe : utilise « Mot de passe oublié » pour en recevoir un par email.", "This account has no password: use “Forgot password” to get one by email.", "هذا الحساب ليس له كلمة مرور: استخدم «نسيت كلمة المرور» لتلقي واحدة عبر البريد الإلكتروني."),
        // Préparation au TOEIC
        ("Séance introuvable.", "Session not found.", "الحصة غير موجودة."),
        ("Type de séance inconnu.", "Unknown session type.", "نوع الحصة غير معروف."),
        ("Test introuvable.", "Test not found.", "الاختبار غير موجود."),
        ("Examen blanc introuvable.", "Practice test not found.", "الاختبار التجريبي غير موجود."),
        ("Leçon introuvable.", "Lesson not found.", "الدرس غير موجود."),
        ("Entraînement inconnu.", "Unknown practice type.", "نوع التمرين غير معروف."),
        ("Test inconnu.", "Unknown test.", "اختبار غير معروف."),
        ("Fiche introuvable.", "Grammar sheet not found.", "البطاقة غير موجودة."),
        ("Rien à réviser pour le moment : reviens plus tard ou entraîne-toi librement.", "Nothing to review right now: come back later or practice freely.", "لا شيء للمراجعة حاليًا: عُد لاحقًا أو تدرّب بحرية."),
        ("Aucune question disponible pour le moment.", "No questions available right now.", "لا توجد أسئلة متاحة حاليًا."),
        ("Cette séance est terminée.", "This session is over.", "انتهت هذه الحصة."),
        ("La partie écoute est close.", "The listening section is closed.", "قسم الاستماع مغلق."),
        ("Commence d'abord la partie lecture.", "Start the reading section first.", "ابدأ قسم القراءة أولًا."),
        ("Le temps est écoulé.", "Time is up.", "انتهى الوقت."),
        ("Cette séance n'est pas encore terminée.", "This session isn't finished yet.", "لم تنتهِ هذه الحصة بعد."),
        ("Score visé entre 10 et 990, par pas de 5.", "Target score between 10 and 990, in steps of 5.", "النتيجة المستهدفة بين 10 و990، بخطوات من 5."),
        ("Niveau inconnu.", "Unknown level.", "مستوى غير معروف."),
        ("Score TOEIC entre 10 et 990, par pas de 5.", "TOEIC score between 10 and 990, in steps of 5.", "نتيجة TOEIC بين 10 و990، بخطوات من 5."),
        ("Temps d'étude entre 5 et 240 minutes par jour.", "Study time between 5 and 240 minutes a day.", "وقت الدراسة بين 5 و240 دقيقة يوميًا."),
        ("Date d'examen invalide.", "Invalid exam date.", "تاريخ الامتحان غير صالح."),
        ("Partie non disponible pour la génération.", "New questions can't be created for this part.", "لا يمكن إنشاء أسئلة جديدة لهذا الجزء."),
        ("Aucune question nouvelle n'a passé les vérifications. Réessaie plus tard.", "No new question passed the checks. Try again later.", "لم يجتز أي سؤال جديد عمليات التحقق. أعد المحاولة لاحقًا."),
    ];

    private static readonly (Regex Pattern, string En, string Ar)[] Compiled =
        Entries.Select(e => (new Regex("^" + Regex.Escape(e.Fr).Replace(@"\{0}", "(.+)") + "$", RegexOptions.Singleline), e.En, e.Ar))
            .ToArray();

    /// <summary>Langue demandée : « lang » dans l'adresse, sinon Accept-Language, sinon anglais.</summary>
    public static string LanguageOf(HttpContext http)
    {
        var requested = http.Request.Query["lang"].ToString();
        if (Supported.Contains(requested)) return requested;
        foreach (var part in http.Request.Headers.AcceptLanguage.ToString().Split(','))
        {
            var code = part.Split(';')[0].Trim().Split('-')[0].ToLowerInvariant();
            if (Supported.Contains(code)) return code;
        }
        return "en";
    }

    /// <summary>Traduit un message français ; un message inconnu est renvoyé tel quel.</summary>
    public static string Translate(string message, string lang)
    {
        if (lang == "fr") return message;
        foreach (var (pattern, en, ar) in Compiled)
        {
            var m = pattern.Match(message);
            if (!m.Success) continue;
            var target = lang == "ar" ? ar : en;
            // Le paramètre peut lui-même être un message connu (bilan non généré : {raison}).
            return m.Groups.Count > 1 ? target.Replace("{0}", Translate(m.Groups[1].Value, lang)) : target;
        }
        return message;
    }

    public static string T(this HttpContext http, string message) => Translate(message, LanguageOf(http));
}

/// <summary>Traduit le champ « message » de toutes les réponses JSON des contrôleurs.</summary>
public class TranslateMessagesFilter : IAsyncResultFilter
{
    public Task OnResultExecutionAsync(ResultExecutingContext context, ResultExecutionDelegate next)
    {
        if (context.Result is ObjectResult { Value: { } value } result
            && value.GetType().GetProperty("message") is { } prop && prop.PropertyType == typeof(string))
        {
            var lang = ApiText.LanguageOf(context.HttpContext);
            if (lang != "fr")
            {
                var copy = new Dictionary<string, object?>();
                foreach (var p in value.GetType().GetProperties())
                    copy[p.Name] = p.GetValue(value);
                copy["message"] = ApiText.Translate((string)prop.GetValue(value)!, lang);
                result.Value = copy;
                result.DeclaredType = null;
            }
        }
        return next();
    }
}
