// Applique le thème et la langue mémorisés avant le premier affichage.
(function () {
  try {
    var root = document.documentElement;
    var theme = localStorage.getItem('replique.theme');
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
    var lang = localStorage.getItem('replique.lang');
    if (lang === 'fr' || lang === 'ar' || lang === 'en') {
      root.lang = lang;
      root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    }
  } catch (e) { /* stockage indisponible */ }
})();
