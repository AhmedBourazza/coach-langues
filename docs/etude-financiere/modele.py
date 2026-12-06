"""
Modèle financier de Réplique (coach-langues) : coût IA par fonctionnalité, par profil, par échelle, et prix Premium.

Aucun appel aux modèles : tout est calculé à partir
  - des TARIFS officiels vérifiés en ligne le 6 décembre 2026 (section TARIFS, sources dans le rapport) ;
  - des MESURES de la table AiUsages (base locale, 125 appels réels des 4 et 5 décembre 2026) ;
  - d'HYPOTHÈSES explicites (section HYPOTHÈSES), à modifier puis relancer :

    python docs/etude-financiere/modele.py > docs/etude-financiere/resultats.md

Chaque nombre du rapport vient de ce fichier. Les montants IA sont en dollars chez les fournisseurs,
convertis en euros au cours BCE ci-dessous ; les prix de vente sont en euros TTC.
"""

# ============================================================================
# TARIFS OFFICIELS (vérifiés le 2026-12-06) — USD par million de tokens sauf mention
# ============================================================================
FLASH_LITE_IN = 0.30       # gemini-3.5-flash-lite, entrée texte/image/vidéo/audio (palier payant, Standard)
FLASH_LITE_OUT = 2.50      # sortie, raisonnement compris
FLASH_LITE_CACHED = 0.03   # entrée relue depuis le cache
TTS_IN = 1.00              # gemini-3.1-flash-tts-preview, entrée texte
TTS_OUT = 20.00            # sortie audio
LIVE_TEXT_IN = 0.75        # gemini-3.8-live
LIVE_AUDIO_IN = 3.00
LIVE_TEXT_OUT = 4.50
LIVE_AUDIO_OUT = 12.00
AUDIO_TOKENS_PER_SECOND = 25   # « Audio tokens correspond to 25 tokens per second of audio »
WHISPER_PER_HOUR = 0.04        # Groq whisper-large-v3-turbo, USD par heure d'audio
WHISPER_MIN_SECONDS = 10       # durée minimale facturée par requête
USD_PER_EUR = 1.0801           # BCE, cours de référence du 4 décembre 2026
CLAUDE_IN, CLAUDE_OUT = 4.00, 20.00          # claude-opus-5-5 (fournisseur secondaire, non actif)
CLAUDE_CACHE_READ, CLAUDE_CACHE_WRITE = 0.20, 5.00

STRIPE_PCT = 0.015         # cartes standard de l'EEE : 1,5 % + 0,25 €
STRIPE_FIXED = 0.25
STRIPE_BILLING_PCT = 0.007 # Stripe Billing (abonnements), paiement à l'utilisation : 0,7 % du volume
VAT = 0.20                 # TVA française, taux normal

# ============================================================================
# MESURES (AiUsages, base locale) — tokens moyens par appel
# ============================================================================
M_SCENE_TURN = dict(n=4, inp=693, out=76)        # réplique du partenaire
M_CORRECTION = dict(n=2, inp=1098, out=165)      # correction d'une réplique de l'apprenant
M_GAME_CALL = dict(n=109, inp=447, out=165)      # appel « jeu » (génération + jugements confondus)
M_TTS = dict(n=10, inp=24, audio_out=157)        # phrase lue pour la première fois (157 tokens ≈ 6,3 s)
M_THINKING = 0                                   # thinkingLevel minimal : 0 token de raisonnement mesuré

# ============================================================================
# HYPOTHÈSES (à ajuster — aucune n'est une mesure)
# ============================================================================
H = dict(
    # Scènes : l'entrée du partenaire grossit avec l'historique (fenêtre de 16 messages).
    partner_base_in=600, tokens_per_history_msg=50, history_window=16, partner_out=80,
    summary_base_in=800, summary_out=450,           # bilan de fin de scène : jamais mesuré
    game_calls_per_game=5,                          # mesuré en dev : 2,3 appels par partie (parties souvent écourtées)
    tts_cache_hit=0.25,                             # part des phrases déjà générées (cache mémoire + base, 1 500 clips)
    dictation_seconds=12,                           # durée moyenne d'une dictée
    gemini_transcription_share=0.0,                 # part des dictées passées au secours Gemini (Groq en panne)
    # Appel vocal en temps réel
    live_partner_talk_share=0.45,                   # part du temps où le partenaire parle
    live_system_tokens=1500,                        # consigne + contexte texte envoyés à l'ouverture
    live_turn_seconds=10,                           # un échange toutes les 10 s
    live_corrections_per_min=2,                     # répliques de 3 mots ou plus, corrigées au stylo rouge
    live_output_text_per_min=100,                   # transcription de la sortie (texte)
)

# Profils d'usage par jour actif (modifiables)
PROFILS = {
    "Occasionnel": dict(days=6,  scenes=1, msgs=8,  games=1, dictations=4,  tts=12,  live_min=0,  live_calls=0),
    "Actif":       dict(days=15, scenes=2, msgs=12, games=3, dictations=12, tts=40,  live_min=4,  live_calls=1),
    "Intensif":    dict(days=26, scenes=4, msgs=20, games=6, dictations=30, tts=100, live_min=15, live_calls=2),
}

# Répartition des utilisateurs actifs du mois (MAU) entre profils
MIX_ALL = {"Occasionnel": 0.60, "Actif": 0.30, "Intensif": 0.10}
MIX_PREMIUM = {"Occasionnel": 0.25, "Actif": 0.50, "Intensif": 0.25}   # les payants utilisent davantage

# Quotas proposés (par jour sauf mention) — servent à plafonner les profils
# Gratuit : voix du navigateur (gratuite, déjà en place quand la voix naturelle est refusée) ; pas d'appel vocal.
FREE = dict(msgs=8, scenes=1, games=2, dictations=10, tts=0, live_min_month=0)
PREMIUM = dict(msgs=100, scenes=8, games=20, dictations=100, tts=40, tts_month=800,
               live_min_month=30, live_min_day=10, live_max_call_min=5)

# Coûts fixes mensuels hors IA par palier de MAU (EUR, hypothèses bâties sur les tarifs Render/Neon/Brevo vérifiés)
def infra_eur(mau):
    usd = lambda x: x / USD_PER_EUR
    if mau <= 500:    return usd(25 + 19) + 0 + 2        # web 1c-2g 25 $ + Postgres 0.5c-1g 19 $ ; Brevo gratuit ; domaine
    if mau <= 1000:   return usd(25 + 40) + 9 + 2        # Postgres 1c-2g ; Brevo Starter
    if mau <= 5000:   return usd(25 + 85 + 55) + 19 + 2  # workspace Pro 25 $ + web 2c-4g + Postgres 1c-4g ; Brevo
    if mau <= 10000:  return usd(25 + 2 * 85 + 100) + 29 + 2
    return usd(25 + 4 * 85 + 160 + 60) + 69 + 2          # 4 instances, Postgres 2c-16g, bande passante

# ============================================================================
# COÛTS UNITAIRES (USD)
# ============================================================================
def text_cost(inp, out, cached=0):
    return ((inp - cached) * FLASH_LITE_IN + cached * FLASH_LITE_CACHED + out * FLASH_LITE_OUT) / 1e6

def partner_in(i):
    """Entrée du partenaire pour la i-ème réplique de l'apprenant (historique = 2i-1 messages, plafonné)."""
    hist = min(2 * i - 1, H["history_window"])
    return H["partner_base_in"] + H["tokens_per_history_msg"] * hist

def scene_cost(msgs):
    """Une scène complète : ouverture + msgs répliques (partenaire + correction) + bilan."""
    opening = text_cost(M_SCENE_TURN["inp"], M_SCENE_TURN["out"])
    turns = sum(text_cost(partner_in(i), H["partner_out"]) + text_cost(M_CORRECTION["inp"], M_CORRECTION["out"])
                for i in range(1, msgs + 1))
    summary = text_cost(H["summary_base_in"] + H["tokens_per_history_msg"] * 2 * msgs, H["summary_out"])
    return dict(opening=opening, turns=turns, summary=summary, total=opening + turns + summary)

GAME_CALL = text_cost(M_GAME_CALL["inp"], M_GAME_CALL["out"])
GAME = GAME_CALL * H["game_calls_per_game"]
TTS_PHRASE = (M_TTS["inp"] * TTS_IN + M_TTS["audio_out"] * TTS_OUT) / 1e6
TTS_REQUEST = TTS_PHRASE * (1 - H["tts_cache_hit"])
DICTATION_GROQ = WHISPER_PER_HOUR * max(WHISPER_MIN_SECONDS, H["dictation_seconds"]) / 3600
DICTATION_GEMINI = text_cost(AUDIO_TOKENS_PER_SECOND * H["dictation_seconds"] + 200, 60)
DICTATION = DICTATION_GROQ * (1 - H["gemini_transcription_share"]) + DICTATION_GEMINI * H["gemini_transcription_share"]
CORRECTION = text_cost(M_CORRECTION["inp"], M_CORRECTION["out"])

def live_call_cost(minutes, rebilled):
    """
    Coût d'un appel. rebilled=False : chaque token facturé une fois (lecture littérale de la grille).
    rebilled=True : tout le contexte accumulé est refacturé en entrée à chaque échange (comportement signalé par des
    développeurs sur le forum officiel, non documenté ; à mesurer : l'application additionne déjà l'usage par échange).
    """
    if minutes <= 0: return 0.0
    sec = minutes * 60
    audio_in = AUDIO_TOKENS_PER_SECOND * sec
    audio_out = AUDIO_TOKENS_PER_SECOND * sec * H["live_partner_talk_share"]
    text_out = H["live_output_text_per_min"] * minutes
    corrections = H["live_corrections_per_min"] * minutes * CORRECTION
    out_cost = (audio_out * LIVE_AUDIO_OUT + text_out * LIVE_TEXT_OUT) / 1e6
    if not rebilled:
        in_cost = (audio_in * LIVE_AUDIO_IN + H["live_system_tokens"] * LIVE_TEXT_IN) / 1e6
    else:
        turns = max(1, round(sec / H["live_turn_seconds"]))
        per_turn_audio = (audio_in + audio_out) / turns
        billed_audio = per_turn_audio * turns * (turns + 1) / 2
        billed_text = H["live_system_tokens"] * turns
        in_cost = (billed_audio * LIVE_AUDIO_IN + billed_text * LIVE_TEXT_IN) / 1e6
    return in_cost + out_cost + corrections

def live_cost(total_min, calls, rebilled):
    if total_min <= 0 or calls <= 0: return 0.0
    return calls * live_call_cost(total_min / calls, rebilled)

# ============================================================================
# PROFILS
# ============================================================================
FEATURES = ["Scènes (texte)", "Jeux", "Dictées", "Voix (TTS)", "Appels vocaux"]

def capped(p, quota):
    """Applique des quotas journaliers à un profil (None = pas de plafond)."""
    if quota is None: return dict(p)
    q = dict(p)
    total_msgs = min(p["scenes"] * p["msgs"], quota["msgs"])
    q["scenes"] = min(p["scenes"], quota["scenes"])
    q["msgs"] = total_msgs / q["scenes"] if q["scenes"] else 0
    q["games"] = min(p["games"], quota["games"])
    q["dictations"] = min(p["dictations"], quota["dictations"])
    q["tts"] = min(p["tts"], quota["tts"])
    if "tts_month" in quota: q["tts"] = min(q["tts"], quota["tts_month"] / max(1, p["days"]))
    live_month = min(p["live_min"] * p["days"], quota["live_min_month"])
    if "live_min_day" in quota: live_month = min(live_month, quota["live_min_day"] * p["days"])
    q["live_min"] = live_month / p["days"] if p["days"] else 0
    if "live_max_call_min" in quota and q["live_min"] > 0:
        q["live_calls"] = max(p["live_calls"], q["live_min"] / quota["live_max_call_min"])
    if q["live_min"] == 0: q["live_calls"] = 0
    return q

def day_cost(p, rebilled):
    """Coût (USD) d'un jour actif, par fonctionnalité."""
    msgs = int(round(p["msgs"]))
    scenes = scene_cost(msgs)["total"] * p["scenes"] if msgs else 0
    return {
        "Scènes (texte)": scenes,
        "Jeux": GAME * p["games"],
        "Dictées": DICTATION * p["dictations"],
        "Voix (TTS)": TTS_REQUEST * p["tts"],
        "Appels vocaux": live_cost(p["live_min"], p["live_calls"], rebilled),
    }

def month_cost(p, rebilled):
    d = day_cost(p, rebilled)
    return {k: v * p["days"] for k, v in d.items()}

def eur(usd): return usd / USD_PER_EUR

def mix_cost(mix, quota, rebilled):
    """Coût mensuel moyen (EUR) d'un utilisateur selon un mélange de profils et des quotas."""
    total = {k: 0.0 for k in FEATURES}
    for name, share in mix.items():
        for k, v in month_cost(capped(PROFILS[name], quota), rebilled).items():
            total[k] += share * eur(v)
    return total

def worst_case_premium(rebilled):
    """Abonné qui épuise chaque quota Premium tous les jours du mois (30 jours)."""
    p = dict(days=30, scenes=PREMIUM["scenes"], msgs=PREMIUM["msgs"] / PREMIUM["scenes"], games=PREMIUM["games"],
             dictations=PREMIUM["dictations"], tts=PREMIUM["tts_month"] / 30,
             live_min=PREMIUM["live_min_month"] / 30, live_calls=0)
    calls = PREMIUM["live_min_month"] / PREMIUM["live_max_call_min"]
    m = month_cost(dict(p, live_min=0), rebilled)
    m["Appels vocaux"] = calls * live_call_cost(PREMIUM["live_max_call_min"], rebilled)
    return {k: eur(v) for k, v in m.items()}

# ============================================================================
# PRIX
# ============================================================================
def pricing(price_ttc, ai_eur, months=1):
    """Un paiement de price_ttc couvrant `months` mois ; ai_eur = coût IA mensuel."""
    ht = price_ttc / (1 + VAT)
    fees = price_ttc * (STRIPE_PCT + STRIPE_BILLING_PCT) + STRIPE_FIXED
    ai = ai_eur * months
    margin = ht - fees - ai
    return dict(ttc=price_ttc, ht=ht, vat=price_ttc - ht, fees=fees, ai=ai, margin=margin, pct=margin / ht)

def price_for_margin(target, ai_eur):
    """Prix TTC mensuel minimal pour atteindre une marge brute cible (sur le HT)."""
    # margin = P/1.2 - P*f - fixed - ai >= target * P/1.2
    f = STRIPE_PCT + STRIPE_BILLING_PCT
    return (STRIPE_FIXED + ai_eur) / ((1 - target) / (1 + VAT) - f)

# ============================================================================
# SORTIE
# ============================================================================
def fmt(x, d=4): return f"{x:,.{d}f}".replace(",", " ").replace(".", ",")
def e2(x): return fmt(x, 2) + " €"

def table(headers, rows):
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---:" if i else "---" for i in range(len(headers))) + "|"]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(out)

def main():
    global PREMIUM
    print("# Résultats du modèle financier (générés par modele.py)\n")
    print(f"Cours : 1 € = {USD_PER_EUR} $ (BCE, 4 décembre 2026). « nominal » : appel vocal facturé une fois par token ; "
          "« refacturé » : contexte de l'appel refacturé à chaque échange (risque à mesurer).\n")

    print("## 1. Coût unitaire par fonctionnalité\n")
    s8, s12, s20 = scene_cost(8), scene_cost(12), scene_cost(20)
    rows = [
        ["Ouverture de scène", "1 (partenaire)", f"{M_SCENE_TURN['inp']} / {M_SCENE_TURN['out']}", "mesuré (n=4)", fmt(s8['opening'] * 1e3, 3)],
        ["Réplique en scène (1ʳᵉ)", "2 (partenaire + correction)", f"{partner_in(1)}+{M_CORRECTION['inp']} / {H['partner_out']}+{M_CORRECTION['out']}", "mesuré + hypothèse", fmt((text_cost(partner_in(1), H['partner_out']) + CORRECTION) * 1e3, 3)],
        ["Réplique en scène (fenêtre pleine)", "2", f"{partner_in(99)}+{M_CORRECTION['inp']} / {H['partner_out']}+{M_CORRECTION['out']}", "hypothèse", fmt((text_cost(partner_in(99), H['partner_out']) + CORRECTION) * 1e3, 3)],
        ["Bilan de fin (12 répliques)", "1", f"{H['summary_base_in'] + H['tokens_per_history_msg'] * 24} / {H['summary_out']}", "hypothèse (jamais mesuré)", fmt(s12['summary'] * 1e3, 3)],
        ["Scène complète de 8 / 12 / 20 répliques", "18 / 26 / 42", "—", "calcul", f"{fmt(s8['total'] * 1e3, 2)} / {fmt(s12['total'] * 1e3, 2)} / {fmt(s20['total'] * 1e3, 2)}"],
        ["Appel « jeu » (moyenne génération + jugement)", "1", f"{M_GAME_CALL['inp']} / {M_GAME_CALL['out']}", "mesuré (n=109)", fmt(GAME_CALL * 1e3, 3)],
        [f"Partie de jeu ({H['game_calls_per_game']} appels)", str(H['game_calls_per_game']), "—", "hypothèse", fmt(GAME * 1e3, 3)],
        ["Phrase lue pour la 1ʳᵉ fois (TTS)", "1", f"{M_TTS['inp']} / {M_TTS['audio_out']} audio", "mesuré (n=10)", fmt(TTS_PHRASE * 1e3, 3)],
        [f"Phrase demandée (cache {int(H['tts_cache_hit'] * 100)} %)", "0,75", "—", "hypothèse", fmt(TTS_REQUEST * 1e3, 3)],
        [f"Dictée Groq ({H['dictation_seconds']} s, min. 10 s facturées)", "1", "—", "tarif + hypothèse", fmt(DICTATION_GROQ * 1e3, 3)],
        [f"Dictée secours Gemini ({H['dictation_seconds']} s)", "1", f"{AUDIO_TOKENS_PER_SECOND * H['dictation_seconds'] + 200} / 60", "hypothèse", fmt(DICTATION_GEMINI * 1e3, 3)],
        ["Correction pendant un appel", "1", f"{M_CORRECTION['inp']} / {M_CORRECTION['out']}", "mesuré (n=2)", fmt(CORRECTION * 1e3, 3)],
    ]
    for m in (1, 3, 5, 10):
        rows.append([f"Appel vocal de {m} min (nominal / refacturé)", "flux", "—", "tarif + hypothèses",
                     f"{fmt(live_call_cost(m, False) * 1e3, 1)} / {fmt(live_call_cost(m, True) * 1e3, 1)}"])
    print(table(["Usage", "Appels IA", "Tokens entrée / sortie", "Source", "Coût (millièmes de $)"], rows))
    print(f"\nPar minute d'appel : nominal {fmt(live_call_cost(10, False) / 10, 4)} $ ; refacturé {fmt(live_call_cost(3, True) / 3, 4)} $ (appel de 3 min) "
          f"à {fmt(live_call_cost(10, True) / 10, 4)} $ (appel de 10 min).\n")

    print("## 2. Crédits : coût réel d'un crédit selon l'action\n")
    rows = [
        ["scene_message (2 crédits)", fmt((text_cost(partner_in(6), H['partner_out']) + CORRECTION) / 2 * 1e3, 3)],
        ["game_turn / game_start (1 crédit)", fmt(GAME_CALL * 1e3, 3)],
        ["transcribe (1 crédit)", fmt(DICTATION * 1e3, 3)],
        ["tts (1 crédit = 3 phrases nouvelles)", fmt(TTS_PHRASE * 3 * 1e3, 3)],
        ["call_10s (2 crédits) — nominal", fmt(live_call_cost(10, False) / 60 / 2 * 1e3, 3)],
        ["call_10s (2 crédits) — refacturé, appel de 10 min", fmt(live_call_cost(10, True) / 60 / 2 * 1e3, 3)],
    ]
    print(table(["Action", "Coût d'un crédit (millièmes de $)"], rows))

    for rebilled, label in ((False, "nominal"), (True, "refacturé")):
        print(f"\n## 3. Profils sans plafond ({label}) — coût par fonctionnalité, en euros\n")
        rows = []
        for name, p in PROFILS.items():
            m = {k: eur(v) for k, v in month_cost(p, rebilled).items()}
            tot = sum(m.values())
            rows.append([name] + [fmt(m[k], 3) for k in FEATURES] + [fmt(tot / p['days'], 4), fmt(tot * 12 / 52, 3), fmt(tot, 3), fmt(tot * 12, 2)])
        print(table(["Profil"] + FEATURES + ["/ jour actif", "/ semaine", "/ mois", "/ an"], rows))

    print("\n## 4. Hypothèses des profils (par jour actif)\n")
    rows = [[n, p['days'], p['scenes'], p['msgs'], p['games'], p['dictations'], p['tts'], p['live_min'], p['live_calls']] for n, p in PROFILS.items()]
    print(table(["Profil", "Jours actifs / mois", "Scènes", "Répliques / scène", "Parties", "Dictées", "Phrases TTS", "Min. d'appel", "Appels"], rows))

    print("\n## 5. Simulation par nombre d'utilisateurs actifs (MAU), tous gratuits et sans plafond\n")
    for rebilled, label in ((False, "nominal"), (True, "refacturé")):
        per_user = mix_cost(MIX_ALL, None, rebilled)
        rows = []
        for n in (100, 500, 1000, 5000, 10000, 50000):
            ai = sum(per_user.values()) * n
            infra = infra_eur(n)
            rows.append([f"{n:,}".replace(",", " "), e2(ai), e2(infra), e2(ai + infra), e2((ai + infra) / n),
                         e2(per_user['Appels vocaux'] * n), e2(per_user['Voix (TTS)'] * n)])
        print(f"### {label} (mélange {', '.join(f'{k} {int(v * 100)} %' for k, v in MIX_ALL.items())})\n")
        print(table(["MAU", "IA / mois", "Infra / mois", "Total / mois", "Par utilisateur", "dont appels", "dont TTS"], rows))
        share = {k: v / sum(per_user.values()) for k, v in per_user.items()}
        print("\nPart de chaque fonctionnalité : " + ", ".join(f"{k} {fmt(v * 100, 1)} %" for k, v in share.items()) + "\n")

    print("## 6. Coût d'un utilisateur selon l'offre (EUR / mois)\n")
    rows = []
    for label, mix, quota in (("Gratuit (quotas proposés)", MIX_ALL, FREE), ("Premium (quotas proposés)", MIX_PREMIUM, PREMIUM)):
        for rebilled, rl in ((False, "nominal"), (True, "refacturé")):
            c = mix_cost(mix, quota, rebilled)
            rows.append([label, rl] + [fmt(c[k], 3) for k in FEATURES] + [fmt(sum(c.values()), 3)])
    for rebilled, rl in ((False, "nominal"), (True, "refacturé")):
        w = worst_case_premium(rebilled)
        rows.append(["Premium, pire cas (tous quotas épuisés 30 j)", rl] + [fmt(w[k], 3) for k in FEATURES] + [fmt(sum(w.values()), 3)])
    print(table(["Offre", "Appels"] + FEATURES + ["Total"], rows))

    free_cost = sum(mix_cost(MIX_ALL, FREE, True).values())
    for rebilled, rl in ((False, "nominal"), (True, "refacturé")):
        ai = sum(mix_cost(MIX_PREMIUM, PREMIUM, rebilled).values())
        print(f"\n## 7. Grille de prix mensuels — coût IA moyen d'un abonné {e2(ai)} ({rl})\n")
        rows = []
        for p in (4.99, 6.99, 7.99, 8.99, 9.99, 12.99, 14.99):
            r = pricing(p, ai)
            rows.append([e2(p), e2(r['ht']), e2(r['vat']), e2(r['fees']), e2(r['ai']), e2(r['margin']), fmt(r['pct'] * 100, 1) + " %"])
        print(table(["Prix TTC", "HT", "TVA 20 %", "Frais Stripe", "Coût IA", "Marge brute", "Marge / HT"], rows))
        print("\nPrix TTC minimal pour une marge brute cible : " +
              ", ".join(f"{int(t * 100)} % → {e2(price_for_margin(t, ai))}" for t in (0.60, 0.70, 0.75, 0.80)) + "\n")

    print("## 8. Abonnement annuel (un paiement par an)\n")
    ai_n = sum(mix_cost(MIX_PREMIUM, PREMIUM, False).values())
    ai_r = sum(mix_cost(MIX_PREMIUM, PREMIUM, True).values())
    rows = []
    for monthly, annual in ((6.99, 59.99), (8.99, 79.99), (9.99, 89.99), (9.99, 99.99), (12.99, 119.99)):
        rn, rr = pricing(annual, ai_n, 12), pricing(annual, ai_r, 12)
        rows.append([e2(monthly), e2(annual), fmt((1 - annual / (12 * monthly)) * 100, 0) + " %", e2(annual / 12), e2(rn['fees']),
                     e2(rn['margin']) + f" ({fmt(rn['pct'] * 100, 1)} %)", e2(rr['margin']) + f" ({fmt(rr['pct'] * 100, 1)} %)"])
    print(table(["Mensuel", "Annuel TTC", "Remise", "Soit / mois", "Frais Stripe / an", "Marge brute / an (nominal)", "Marge brute / an (refacturé)"], rows))

    print("\n## 8 bis. Sensibilité : marge brute selon le quota d'appel vocal (appels de 5 min max)\n")
    rows = []
    saved = dict(PREMIUM)
    for minutes in (0, 15, 30, 60, 120):
        PREMIUM = dict(saved, live_min_month=minutes, live_min_day=max(10, minutes))
        line = [f"{minutes} min / mois"]
        for rebilled in (False, True):
            ai = sum(mix_cost(MIX_PREMIUM, PREMIUM, rebilled).values())
            w = sum(worst_case_premium(rebilled).values())
            line += [e2(ai), fmt(pricing(8.99, ai)['pct'] * 100, 1) + " %", fmt(pricing(9.99, ai)['pct'] * 100, 1) + " %", e2(w)]
        rows.append(line)
    PREMIUM = saved
    print(table(["Quota d'appel", "IA moy. (nominal)", "Marge 8,99", "Marge 9,99", "Pire cas", "IA moy. (refacturé)", "Marge 8,99", "Marge 9,99", "Pire cas"], rows))

    full_model(9.99, True, "appels refacturés : hypothèse prudente", free_cost)

    print("\n## 10. Point mort selon le prix, la conversion et le scénario d'appel\n")
    print(f"Coût mensuel d'un utilisateur gratuit (quotas proposés) : {e2(free_cost)}. Charges fixes : infrastructure du palier atteint.\n")
    rows = []
    for rebilled, rl in ((False, "nominal"), (True, "refacturé")):
        ai = sum(mix_cost(MIX_PREMIUM, PREMIUM, rebilled).values())
        for price in (7.99, 8.99, 9.99, 12.99):
            line = [rl, e2(price)]
            for conv in (0.02, 0.05, 0.10, 0.15):
                line.append(break_even(price, ai, conv, free_cost))
            rows.append(line)
    print(table(["Appels", "Prix TTC", "Conversion 2 %", "5 %", "10 %", "15 %"], rows))
    print("\nLecture : abonnés nécessaires (et utilisateurs actifs du mois correspondants) pour couvrir IA, Stripe, gratuits et infrastructure.")

    print("\n## 10 bis. Offre gratuite actuelle (40 crédits / jour en production) : un compte qui dépense tout sur une seule action\n")
    credits = 40
    cases = [
        ("Scènes (2 crédits / réplique)", credits / 2 * (text_cost(partner_in(8), H["partner_out"]) + CORRECTION)),
        ("Jeux (1 crédit / appel)", credits * GAME_CALL),
        ("Dictées (1 crédit)", credits * DICTATION),
        ("Voix naturelle (1 crédit / 3 phrases nouvelles)", credits * 3 * TTS_PHRASE),
        ("Appel vocal, nominal (2 crédits / 10 s → 200 s)", live_call_cost(credits / 2 * 10 / 60, False)),
        ("Appel vocal, refacturé (un appel de 200 s)", live_call_cost(credits / 2 * 10 / 60, True)),
    ]
    print(table(["Action", "Coût / jour", "Coût / mois (30 j)"], [[n, fmt(eur(c), 3) + " €", e2(eur(c) * 30)] for n, c in cases]))

    print("\n## 11. Variante : Claude Opus 5.5 comme fournisseur du texte (déjà branché, non actif)\n")
    def claude(inp, out, cached=0): return ((inp - cached) * CLAUDE_IN + cached * CLAUDE_CACHE_READ + out * CLAUDE_OUT) / 1e6
    g = text_cost(partner_in(8), H["partner_out"]) + CORRECTION
    c = claude(partner_in(8), H["partner_out"]) + claude(M_CORRECTION["inp"], M_CORRECTION["out"])
    c_cache = claude(partner_in(8), H["partner_out"], cached=partner_in(8) - 150) + claude(M_CORRECTION["inp"], M_CORRECTION["out"], cached=700)
    print(table(["Réplique en scène (partenaire + correction)", "Coût (millièmes de $)", "Rapport à Gemini"], [
        ["Gemini 3.5 Flash-Lite", fmt(g * 1e3, 3), "1"],
        ["Claude Opus 5.5, sans cache", fmt(c * 1e3, 3), fmt(c / g, 1)],
        ["Claude Opus 5.5, cache relu (si la partie stable dépasse 512 tokens)", fmt(c_cache * 1e3, 3), fmt(c_cache / g, 1)],
    ]))

    offers_section()

# ============================================================================
# APPEL EN PIPELINE ET OFFRES À GAIN GARANTI (ajout du 6 décembre 2026)
# ============================================================================
# Appel en pipeline : transcription Groq, réplique et correction Gemini Flash-Lite, voix Google Cloud.
GOOGLE_TTS_CHIRP3HD = 30.0  # USD par million de caractères au-delà du palier gratuit (Chirp 3 HD, tarif officiel)
GOOGLE_TTS_WAVENET = 4.0    # idem, WaveNet
# Mesures des appels du 6 décembre 2026 (journaux de l'API, 11 répliques) : valeurs les plus hautes observées.
M_CALL_TURN = dict(inp=941, out=56)          # réplique du partenaire (historique plafonné à 24 lignes)
M_CALL_CORRECTION = dict(inp=1212, out=121)  # correction de la phrase de l'apprenant
# Hypothèses pessimistes : le gain doit tenir pour l'abonné qui épuise tous ses quotas.
G = dict(call_turns_per_min=4, call_chars_per_reply=100, tts_chars_per_phrase=80,
         infra_per_sub_eur=0.10, min_gain_eur=5.0)
CALL_TURN = (text_cost(**M_CALL_TURN) + text_cost(**M_CALL_CORRECTION)
             + WHISPER_PER_HOUR * WHISPER_MIN_SECONDS / 3600)

def pipeline_minute(voice_per_million):
    """Coût (USD) d'une minute d'appel en pipeline, palier gratuit de la voix ignoré."""
    return G["call_turns_per_min"] * (CALL_TURN + G["call_chars_per_reply"] * voice_per_million / 1e6)

# Quotas mensuels : ce sont eux qui garantissent le gain (une limite par jour peut être plus haute).
OFFRES = {
    "Premium mensuel": dict(price=9.99, months=1, repliques=450, scenes=45, parties=90, dictees=300, phrases=230, appel_min=75),
    "Premium annuel": dict(price=114.99, months=12, repliques=450, scenes=45, parties=90, dictees=300, phrases=230, appel_min=75),
    "Intensif mensuel": dict(price=14.99, months=1, repliques=1500, scenes=150, parties=240, dictees=1000, phrases=450, appel_min=170),
}
ESSAI = dict(days=7, repliques=8, scenes=1, parties=2, dictees=10, appel_min=10)  # par jour, voix du navigateur hors appel

def worst_case_offer(q, voice=GOOGLE_TTS_CHIRP3HD):
    """Coût IA (EUR) d'un abonné qui épuise chaque quota mensuel, par fonctionnalité."""
    replique = text_cost(partner_in(99), H["partner_out"]) + CORRECTION
    # Bilans : l'entrée grossit de 2 messages par réplique, quelle que soit la répartition entre scènes.
    bilans = text_cost(q["scenes"] * H["summary_base_in"] + 2 * H["tokens_per_history_msg"] * q["repliques"],
                       q["scenes"] * H["summary_out"])
    usd = {
        "Scènes (texte)": q["repliques"] * replique + q["scenes"] * text_cost(M_SCENE_TURN["inp"], M_SCENE_TURN["out"]) + bilans,
        "Jeux": q["parties"] * GAME,
        "Dictées": q["dictees"] * max(DICTATION_GROQ, DICTATION_GEMINI),
        "Voix (TTS)": q.get("phrases", 0) * G["tts_chars_per_phrase"] * voice / 1e6,
        "Appels vocaux": q["appel_min"] * pipeline_minute(voice),
    }
    return {k: eur(v) for k, v in usd.items()}

def offers_section():
    print("\n## 12. Offres à gain garanti (appel en pipeline, voix Chirp 3 HD)\n")
    print(f"Minute d'appel en pipeline (pessimiste : {G['call_turns_per_min']} répliques/min, {G['call_chars_per_reply']} caractères "
          f"par réplique) : {e2(eur(pipeline_minute(GOOGLE_TTS_CHIRP3HD)) * 60)} de l'heure avec Chirp 3 HD, "
          f"{e2(eur(pipeline_minute(GOOGLE_TTS_WAVENET)) * 60)} avec WaveNet, {e2(eur(pipeline_minute(0)) * 60)} sans la voix "
          f"(voix auto-hébergée). Phrase lue : {G['tts_chars_per_phrase']} caractères.\n")
    rows = []
    for name, q in OFFRES.items():
        cost = worst_case_offer(q)
        r = pricing(q["price"], sum(cost.values()), q["months"])
        gain = r["margin"] / q["months"] - G["infra_per_sub_eur"]
        quotas = (f"{q['repliques']} répliques, {q['scenes']} scènes, {q['parties']} parties, {q['dictees']} dictées, "
                  f"{q['phrases']} phrases lues, {q['appel_min']} min d'appel")
        rows.append([name, e2(q["price"]), quotas] + [fmt(cost[k], 2) for k in FEATURES] + [e2(sum(cost.values())), e2(gain)])
    print(table(["Offre", "Prix TTC", "Quotas par mois"] + FEATURES + ["IA pire cas / mois", "Gain net minimum / mois"], rows))
    print(f"\nGain net = HT − frais Stripe − IA − {e2(G['infra_per_sub_eur'])} d'infrastructure, pour un abonné qui épuise tous ses quotas. "
          f"Objectif : au moins {e2(G['min_gain_eur'])}.\n")

    rows = []
    for price in (99.99, 109.99, 114.99, 119.99):
        q = dict(OFFRES["Premium annuel"], price=price)
        cost = sum(worst_case_offer(q).values())
        gain = pricing(price, cost, 12)["margin"] / 12 - G["infra_per_sub_eur"]
        rows.append([e2(price), e2(price / 12), fmt(max(0.0, 1 - price / (12 * 9.99)) * 100, 0) + " %", e2(gain)])
    print(table(["Premium annuel TTC", "Soit / mois", "Remise sur 12 × 9,99 €", "Gain net minimum / mois"], rows))

    print()
    for minutes in (10, 5):
        e = dict(ESSAI, appel_min=minutes)
        trial = eur(e["days"] * (e["repliques"] * (text_cost(partner_in(99), H["partner_out"]) + CORRECTION)
                                 + e["scenes"] * text_cost(H["summary_base_in"] + 2 * H["tokens_per_history_msg"] * e["repliques"], H["summary_out"])
                                 + e["parties"] * GAME + e["dictees"] * DICTATION_GROQ
                                 + e["appel_min"] * pipeline_minute(GOOGLE_TTS_CHIRP3HD)))
        print(f"- Essai gratuit de {e['days']} jours, {minutes} min d'appel par jour (Chirp 3 HD) : {e2(trial)} au plus par essai, payé une "
              "seule fois. Coût des essais par abonné : " + ", ".join(f"{e2(trial * (1 - c) / c)} à {int(c * 100)} % de conversion"
                                                                     for c in (0.02, 0.05, 0.10)) + ".")

def break_even(price, ai, conv, free_cost):
    r = pricing(price, ai)
    unit = r['margin'] - free_cost * (1 - conv) / conv  # chaque abonné porte (1-c)/c gratuits
    if unit <= 0:
        return f"jamais ({e2(unit)} / abonné)"
    subs = 1.0
    for _ in range(50):  # le palier d'infra dépend du nombre d'utilisateurs
        subs = infra_eur(subs / conv) / unit
    subs = int(subs) + 1
    return f"{subs} ({int(subs / conv):,} MAU)".replace(",", " ")

def full_model(price, rebilled, rl, free_cost):
    ai = sum(mix_cost(MIX_PREMIUM, PREMIUM, rebilled).values())
    r = pricing(price, ai)
    print(f"\n## 9. Modèle complet : {e2(price)} TTC ({rl})\n")
    print(f"Par abonné : HT {e2(r['ht'])}, Stripe {e2(r['fees'])}, IA {e2(r['ai'])}, marge brute {e2(r['margin'])} / mois. "
          f"Par utilisateur gratuit : {e2(free_cost)} / mois.\n")
    rows = []
    for conv in (0.02, 0.05, 0.10, 0.15):
        for n in (1000, 5000, 10000, 50000):
            subs = n * conv
            free = n - subs
            rev_ht = subs * r['ht']
            costs = subs * (r['fees'] + r['ai']) + free * free_cost + infra_eur(n)
            rows.append([f"{int(conv * 100)} %", f"{n:,}".replace(",", " "), int(subs), e2(rev_ht), e2(costs), e2(rev_ht - costs),
                         fmt((rev_ht - costs) / rev_ht * 100, 1) + " %"])
    print(table(["Conversion", "MAU", "Abonnés", "CA HT / mois", "Coûts / mois (IA, Stripe, gratuits, infra)", "Résultat d'exploitation*", "Sur CA HT"], rows))
    print("\n* Avant cotisations sociales, impôt et frais non modélisés (comptabilité, marketing, support) : ce n'est pas un bénéfice net.")

if __name__ == "__main__":
    main()
