"""
Simulation du coût de la conversation vocale de Réplique selon l'architecture, la durée et le profil de conversation.

Aucun appel aux modèles. Sources des tarifs : section TARIFS (vérifiés en ligne le 6 décembre 2026, liens dans
comparaison-modeles.md). Tout ce qui n'est pas un tarif officiel ou une mesure est marqué HYPOTHÈSE ou ESTIMATION
et se modifie ici, puis :

    python docs/recherche-vocale/simulation_vocale.py > docs/recherche-vocale/simulations-financieres.md
"""
import math

USD_PER_EUR = 1.0801  # BCE, 4 décembre 2026

# ============================================================================
# TARIFS OFFICIELS (USD) — vérifiés le 2026-12-06
# ============================================================================
P = dict(
    # Speech-to-speech
    gemini_live_audio_in=3.00, gemini_live_audio_out=12.00, gemini_live_text_in=0.75, gemini_live_text_out=4.50,  # /1M
    gemini_audio_tok_s=25,
    rt_mini_audio_in=10.00, rt_mini_audio_out=20.00, rt_mini_cached=0.30,   # gpt-realtime-mini /1M
    rt_user_tok_s=10, rt_assistant_tok_s=20,                                # « 1 token / 100 ms » et « / 50 ms »
    gpt_live_active_min=0.05, gpt_live_standby_min=0.02,                    # gpt-live-1.1, par minute
    deepgram_agent_h=4.50, deepgram_agent_byo_llm_tts_h=3.00,               # Voice Agent API, par heure de connexion
    cartesia_agent_min=0.03, elevenlabs_agent_min=0.08,                     # + LLM facturé à part
    # Speech-to-text
    groq_whisper_turbo_h=0.04, groq_min_s=10,
    deepgram_nova3_multi_min=0.0058,          # streaming, facturé à la seconde d'audio envoyé
    voxtral_rt_min=0.008,                     # Mistral Voxtral Mini Transcribe Realtime 3
    assemblyai_agent_h=0.45,                  # facturé à la durée de session (silences compris)
    azure_stt_h=1.00,
    openai_gpt_transcribe_min=0.0045,
    # LLM (/1M tokens : entrée, sortie)
    flash_lite_35=(0.30, 2.50), flash_lite_31=(0.25, 1.50), haiku_55=(0.10, 0.50), gpt5_nano=(0.05, 0.40),
    mistral_small_4=(0.15, 0.60), gpt_oss_20b_groq=(0.17, 0.36),
    # Text-to-speech (/1M caractères, sauf Gemini : /1M tokens audio)
    wavenet=4.0, neural2=16.0, chirp3_hd=30.0, voxtral_tts=13.0, azure_neural=15.0, azure_neural_commit=7.5,
    openai_tts1=15.0, aura2=30.0, cartesia=38.0, elevenlabs_flash=40.0,
    gemini38_flash_lite_tts_audio=12.0,       # prix normal à partir du 1er janvier 2027 (6 $ en promotion jusqu'au 31/12/2026)
    gemini38_flash_tts_audio=18.0,
    # Infrastructure
    render_egress_gb=0.15, hetzner_gex45_eur_month=214.0, runpod_l40s_h=1.09,
    stripe_pct=0.015 + 0.007, stripe_fixed=0.25, vat=0.20,
)

# ============================================================================
# HYPOTHÈSES (à valider par des mesures)
# ============================================================================
H = dict(
    chars_per_s=13,            # ≈ 750-800 caractères par minute de voix (repère Cartesia)
    reply_s=7,                 # durée moyenne d'une réplique de l'IA (consigne : 1-2 phrases)
    partner_in=1400,           # tokens d'entrée par réplique : consigne + contexte + 16 messages (mesuré : 693 en début de scène)
    partner_out=40,            # réplique orale courte
    reasoning_out=dict(gpt5_nano=64),   # tokens de raisonnement estimés (0 mesuré sur Flash-Lite en « minimal »)
    correction_in=1098, correction_out=165,   # MESURÉ (Flash-Lite)
    corrected_share=0.8,       # part des répliques de 3 mots ou plus
    corrections_batch=1,       # 1 = une correction par réplique (actuel) ; 3 = groupées par 3 (proposition)
    live_context_cap=128_000,  # contexte maximal d'une session Live (compression glissante au-delà)
    call_min=10,               # durée d'un appel (maximum actuel) : le contexte repart de zéro à chaque appel
    rt_cache_hit=0.9,          # part du contexte relu depuis le cache chez OpenAI (« best-effort »)
    # Transmission : Opus 24 kbit/s dans chaque sens (WebRTC) vs PCM actuel (16 kHz montant, 24 kHz descendant)
    pcm_out_gb_h=(16000 * 2 + 24000 * 2) * 3600 / 1e9,
    opus_out_gb_h=2 * 24000 / 8 * 3600 / 1e9,
    # Auto-hébergement (ESTIMATIONS à mesurer par un banc d'essai)
    convs_per_gpu=24,          # conversations simultanées (STT + TTS) par GPU 24-48 Go
    peak_share=0.30, peak_window_h=2,   # 30 % des minutes vocales du jour dans les 2 heures les plus chargées
    spare_gpus=1,
    ops_eur_month=400,         # maintenance des GPU (temps, supervision), dès qu'on auto-héberge
)

# Profils de conversation : part du temps de connexion (apprenant, IA, silence) et part de voix IA coupée
PROFILS = {
    "1. L'apprenant parle beaucoup":   dict(learner=0.45, ai=0.25, silence=0.30, cut=0.00),
    "2. Autant l'un que l'autre":      dict(learner=0.35, ai=0.35, silence=0.30, cut=0.00),
    "3. L'IA parle davantage":         dict(learner=0.20, ai=0.50, silence=0.30, cut=0.00),
    "4. Interruptions fréquentes":     dict(learner=0.35, ai=0.35, silence=0.30, cut=0.20),
    "5. Silences fréquents":           dict(learner=0.20, ai=0.25, silence=0.55, cut=0.00),
}
PRUDENT = "2. Autant l'un que l'autre"

# ============================================================================
# BRIQUES DE COÛT (USD par heure de connexion)
# ============================================================================
def timings(p):
    learner_s, ai_s = 3600 * p["learner"], 3600 * p["ai"]
    turns = ai_s / H["reply_s"]
    return dict(learner_s=learner_s, ai_s=ai_s, silence_s=3600 * p["silence"], turns=turns,
                utt_s=learner_s / turns, ai_gen_s=ai_s * (1 + p["cut"]))

def stt(kind, t):
    if kind == "groq":      return t["turns"] * max(P["groq_min_s"], t["utt_s"]) / 3600 * P["groq_whisper_turbo_h"]
    if kind == "deepgram":  return (t["learner_s"] + t["turns"]) / 60 * P["deepgram_nova3_multi_min"]   # 1 s de marge par énoncé
    if kind == "voxtral":   return (t["learner_s"] + t["turns"]) / 60 * P["voxtral_rt_min"]
    if kind == "assemblyai": return P["assemblyai_agent_h"]
    if kind == "azure":     return (t["learner_s"] + t["turns"]) / 3600 * P["azure_stt_h"]
    if kind == "openai":    return (t["learner_s"] + t["turns"]) / 60 * P["openai_gpt_transcribe_min"]
    return 0.0  # auto-hébergé (dans l'infra) ou navigateur

def llm_call(model, inp, out):
    pin, pout = P[model]
    return (inp * pin + (out + H["reasoning_out"].get(model, 0)) * pout) / 1e6

def llm(model, t, corrector=None):
    partner = t["turns"] * llm_call(model, H["partner_in"], H["partner_out"])
    lines = t["turns"] * H["corrected_share"]
    k = H["corrections_batch"]
    per_call = llm_call(corrector or model, H["correction_in"] + 60 * (k - 1), H["correction_out"] * k)
    return partner + lines / k * per_call

def tts(kind, t):
    chars = t["ai_gen_s"] * H["chars_per_s"]
    if kind.startswith("gemini38"):
        return t["ai_gen_s"] * P["gemini_audio_tok_s"] * P[kind + "_audio"] / 1e6
    return chars * P[kind] / 1e6 if kind in P else 0.0

def transmission(opus):
    return (H["opus_out_gb_h"] if opus else H["pcm_out_gb_h"]) * P["render_egress_gb"]

def gemini_live(t, rebilled):
    # Micro envoyé en continu sauf pendant que le partenaire parle (code actuel) : apprenant + silences.
    tok = P["gemini_audio_tok_s"]
    audio_in = (t["learner_s"] + t["silence_s"]) * tok
    audio_out = t["ai_gen_s"] * tok
    out_cost = audio_out * P["gemini_live_audio_out"] / 1e6 + t["turns"] * 30 * P["gemini_live_text_out"] / 1e6
    if not rebilled:
        return audio_in * P["gemini_live_audio_in"] / 1e6 + 1500 * P["gemini_live_text_in"] / 1e6 + out_cost
    calls = 60 / H["call_min"]
    n = max(1, int(t["turns"] / calls))
    per_turn = (audio_in + audio_out) / calls / n
    billed = calls * sum(min(H["live_context_cap"], 1500 + per_turn * k) for k in range(1, n + 1))
    return billed * P["gemini_live_audio_in"] / 1e6 + out_cost

def realtime_mini(t):
    user = t["learner_s"] * P["rt_user_tok_s"]
    assistant = t["ai_gen_s"] * P["rt_assistant_tok_s"]
    calls = 60 / H["call_min"]
    n = max(1, int(t["turns"] / calls))
    per_turn = (user + assistant) / calls / n
    context = calls * sum(1500 + per_turn * (k - 1) for k in range(1, n + 1))   # conversation entière relue à chaque réponse
    fresh = user + 1500 * calls
    cached = max(0.0, context - fresh)
    hit = H["rt_cache_hit"]
    in_cost = (fresh + cached * (1 - hit)) * P["rt_mini_audio_in"] / 1e6 + cached * hit * P["rt_mini_cached"] / 1e6
    return in_cost + assistant * P["rt_mini_audio_out"] / 1e6 + stt("openai", t)

# ============================================================================
# ARCHITECTURES
# ============================================================================
def arch_costs(name, p, self_host_eur_h=0.0):
    """Coût (USD par heure de connexion) par poste : stt, llm, tts, audio (speech-to-speech), infra, transmission."""
    t = timings(p)
    z = dict(stt=0.0, llm=0.0, tts=0.0, audio=0.0, infra=0.0, transmission=transmission(opus=False))
    corrections_fl = t["turns"] * H["corrected_share"] * llm_call("flash_lite_35", H["correction_in"], H["correction_out"])
    if name == "A0 Gemini Live 3.8 (actuel), nominal":
        z.update(audio=gemini_live(t, False), llm=corrections_fl)
    elif name == "A0 Gemini Live 3.8 (actuel), refacturé":
        z.update(audio=gemini_live(t, True), llm=corrections_fl)
    elif name == "A1 OpenAI gpt-realtime-mini":
        z.update(audio=realtime_mini(t), llm=corrections_fl)
    elif name == "A2 OpenAI gpt-live-1.1":
        active = (p["learner"] + p["ai"]) * 60
        z.update(audio=active * P["gpt_live_active_min"] + p["silence"] * 60 * P["gpt_live_standby_min"], llm=corrections_fl)
    elif name == "A3 Deepgram Voice Agent (tout compris)":
        z.update(audio=P["deepgram_agent_h"], llm=corrections_fl)
    elif name == "A4 Cartesia Agents + Haiku 5.5":
        z.update(audio=P["cartesia_agent_min"] * 60, llm=llm("haiku_55", t))
    elif name == "A5 ElevenLabs Agents + Haiku 5.5":
        z.update(audio=P["elevenlabs_agent_min"] * 60, llm=llm("haiku_55", t))
    elif name == "B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS":
        z.update(stt=stt("groq", t), llm=llm("flash_lite_35", t), tts=tts("gemini38_flash_lite_tts", t), transmission=transmission(True))
    elif name == "B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS":
        z.update(stt=stt("deepgram", t), llm=llm("flash_lite_35", t), tts=tts("voxtral_tts", t), transmission=transmission(True))
    elif name == "B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS":
        z.update(stt=stt("voxtral", t), llm=llm("mistral_small_4", t), tts=tts("voxtral_tts", t), transmission=transmission(True))
    elif name == "B4 Azure : STT + gpt-5-nano + Neural TTS":
        z.update(stt=stt("azure", t), llm=llm("gpt5_nano", t), tts=tts("azure_neural", t), transmission=transmission(True))
    elif name == "B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic":
        z.update(stt=stt("deepgram", t), llm=llm("haiku_55", t), tts=tts("cartesia", t), transmission=transmission(True))
    elif name == "B6 Groq Whisper + Haiku 5.5 + Google WaveNet":
        z.update(stt=stt("groq", t), llm=llm("haiku_55", t), tts=tts("wavenet", t), transmission=transmission(True))
    elif name == "B7 Groq Whisper + Haiku 5.5 + Voxtral TTS":
        z.update(stt=stt("groq", t), llm=llm("haiku_55", t), tts=tts("voxtral_tts", t), transmission=transmission(True))
    elif name == "C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5":
        z.update(llm=llm("haiku_55", t), infra=self_host_eur_h * USD_PER_EUR, transmission=transmission(True))
    elif name == "C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5":
        z.update(llm=llm("haiku_55", t), transmission=0.0)
    z["total"] = sum(z.values())
    return z

ARCHS = [
    "A0 Gemini Live 3.8 (actuel), nominal", "A0 Gemini Live 3.8 (actuel), refacturé", "A1 OpenAI gpt-realtime-mini",
    "A2 OpenAI gpt-live-1.1", "A3 Deepgram Voice Agent (tout compris)", "A4 Cartesia Agents + Haiku 5.5",
    "A5 ElevenLabs Agents + Haiku 5.5",
    "B1 Groq Whisper + Flash-Lite 3.5 + Gemini 3.8 Flash-Lite TTS", "B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS",
    "B3 Mistral : Voxtral RT + Small 4 + Voxtral TTS", "B4 Azure : STT + gpt-5-nano + Neural TTS",
    "B5 Deepgram Nova-3 + Haiku 5.5 + Cartesia Sonic", "B6 Groq Whisper + Haiku 5.5 + Google WaveNet",
    "B7 Groq Whisper + Haiku 5.5 + Voxtral TTS",
    "C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5", "C2 Navigateur (voix et reconnaissance locales) + Haiku 5.5",
]
FINALISTS = ["B7 Groq Whisper + Haiku 5.5 + Voxtral TTS", "B6 Groq Whisper + Haiku 5.5 + Google WaveNet",
             "B2 Deepgram Nova-3 + Flash-Lite 3.5 + Voxtral TTS", "C1 Auto-hébergé (Whisper + Chatterbox) + Haiku 5.5"]

# ============================================================================
# AUTO-HÉBERGEMENT : coût par heure selon l'échelle
# ============================================================================
def self_host_eur_per_hour(voice_hours_month):
    if voice_hours_month <= 0: return 0.0
    daily_h = voice_hours_month / 30
    peak = daily_h * H["peak_share"] / H["peak_window_h"]
    gpus = math.ceil(peak / H["convs_per_gpu"]) + H["spare_gpus"]
    return (gpus * P["hetzner_gex45_eur_month"] + H["ops_eur_month"]) / voice_hours_month

# ============================================================================
# USAGE PREMIUM ET OFFRE
# ============================================================================
# Répartition HYPOTHÉTIQUE des abonnés : (part, minutes par jour actif, jours actifs par mois)
PREMIUM_MIX = [(0.40, 10, 15), (0.35, 30, 20), (0.20, 60, 25), (0.05, 120, 30)]
NON_VOICE_EUR = 2.28   # coût IA hors appels d'un abonné (étude financière précédente, scénario sans appel)
FREE_EUR = 0.17        # coût d'un utilisateur gratuit (étude précédente) — sans appel vocal
FREE_VOICE_MIN = 5 * 8 # HYPOTHÈSE : 5 min d'appel découverte, 8 jours par mois

def premium_avg_minutes():
    return sum(s * m * d for s, m, d in PREMIUM_MIX)

def pricing(price_ttc, cost_eur, months=1):
    ht = price_ttc / (1 + P["vat"])
    fees = price_ttc * P["stripe_pct"] + P["stripe_fixed"]
    margin = ht - fees - cost_eur * months
    return dict(ht=ht, fees=fees, margin=margin, pct=margin / ht)

# ============================================================================
# SORTIE
# ============================================================================
def f(x, d=2): return f"{x:,.{d}f}".replace(",", " ").replace(".", ",")
def eur(usd): return usd / USD_PER_EUR
def e(x, d=2): return f(x, d) + " €"

def table(headers, rows):
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---:" if i else "---" for i in range(len(headers))) + "|"]
    return "\n".join(out + ["| " + " | ".join(str(c) for c in r) + " |" for r in rows])

def main():
    ref_hours = 1000 * premium_avg_minutes() / 60       # 1 000 abonnés au comportement moyen
    sh_ref = self_host_eur_per_hour(ref_hours)

    print("# Simulations financières — conversation vocale\n")
    print("*Généré par `simulation_vocale.py` le 6 décembre 2026. Aucun appel aux modèles. Tarifs officiels vérifiés le même jour "
          "(sources : `comparaison-modeles.md`) ; tout le reste est **hypothèse** ou **estimation**, modifiable dans le script.*\n")
    print(f"Cours : 1 € = {USD_PER_EUR} $. Prix : 9,99 € TTC/mois, soit {e(9.99 / 1.2)} HT ; "
          f"après Stripe, {e(pricing(9.99, 0)['margin'])} par abonné et par mois pour **tout** payer (IA, infra, gratuits).\n")
    print(f"Auto-hébergement : coût par heure calculé pour 1 000 abonnés au comportement moyen ({f(ref_hours, 0)} h de voix par mois) : "
          f"**{e(sh_ref, 3)} par heure** (GPU Hetzner GEX45 + maintenance). Il baisse avec le volume (section 6).\n")

    print("## 1. Coût d'une heure de connexion, profil « autant l'un que l'autre » (USD)\n")
    rows = []
    p = PROFILS[PRUDENT]
    for a in ARCHS:
        c = arch_costs(a, p, sh_ref)
        rows.append([a] + [f(c[k], 3) for k in ("stt", "llm", "tts", "audio", "infra", "transmission")] + [f"**{f(c['total'], 3)}**"])
    print(table(["Architecture", "STT", "LLM (partenaire + corrections)", "TTS", "Audio speech-to-speech", "Infra GPU", "Transmission", "Total / h"], rows))
    print("\n*Speech-to-speech : la colonne « Audio » regroupe compréhension, réponse et voix, facturées ensemble.*")

    print("\n## 2. Sensibilité au profil de conversation (USD par heure de connexion)\n")
    rows = []
    for a in ARCHS:
        rows.append([a] + [f(arch_costs(a, p, sh_ref)["total"], 3) for p in PROFILS.values()])
    print(table(["Architecture"] + list(PROFILS), rows))

    print("\n## 3. Coût mensuel (30 jours) selon la durée quotidienne, profil prudent (EUR)\n")
    rows = []
    for a in ARCHS:
        h = arch_costs(a, PROFILS[PRUDENT], sh_ref)["total"]
        rows.append([a] + [e(eur(h) * m / 60 * 30) for m in (30, 60, 90, 120)])
    print(table(["Architecture", "30 min/jour", "1 h/jour", "1 h 30/jour", "2 h/jour"], rows))

    print("\n## 4. Détail des architectures retenues, 2 h par jour pendant 30 jours (EUR)\n")
    for a in FINALISTS:
        print(f"### {a}\n")
        rows = []
        for name, p in PROFILS.items():
            c = arch_costs(a, p, sh_ref)
            m = {k: eur(v) * 60 for k, v in c.items()}
            rows.append([name] + [e(m[k]) for k in ("stt", "llm", "tts", "audio", "infra", "transmission")] + [f"**{e(m['total'])}**"])
        print(table(["Profil", "STT", "LLM", "TTS", "Audio", "Infra", "Transmission", "Total / mois"], rows) + "\n")

    print("## 5. Rentabilité à prix inchangé (9,99 € / mois)\n")
    avg_min = premium_avg_minutes()
    print(f"Usage vocal moyen **hypothétique** d'un abonné : {f(avg_min, 0)} min/mois ({f(avg_min / 30, 0)} min/jour en moyenne), "
          "répartition : " + ", ".join(f"{int(s * 100)} % à {m} min sur {d} j" for s, m, d in PREMIUM_MIX) + ". "
          f"Coût IA hors appels ajouté à chacun : {e(NON_VOICE_EUR)} (étude précédente).\n")
    behaviors = [("Abonné moyen", avg_min), ("1 h par jour", 60 * 30), ("2 h par jour", 120 * 30)]
    rows = []
    for a in ARCHS:
        line = [a]
        for _, minutes in behaviors:
            cost = eur(arch_costs(a, PROFILS[PRUDENT], sh_ref)["total"]) * minutes / 60 + NON_VOICE_EUR
            r = pricing(9.99, cost)
            line.append(f"{e(cost)} → {e(r['margin'])} ({f(r['pct'] * 100, 0)} %)")
        rows.append(line)
    print(table(["Architecture"] + [f"{b} : coût → marge brute" for b, _ in behaviors], rows))

    print("\n### Annuel 99,99 € TTC (8,33 € par mois)\n")
    rows = []
    for a in FINALISTS:
        line = [a]
        for _, minutes in behaviors:
            cost = eur(arch_costs(a, PROFILS[PRUDENT], sh_ref)["total"]) * minutes / 60 + NON_VOICE_EUR
            r = pricing(99.99, cost, 12)
            line.append(f"{e(r['margin'] / 12)} / mois ({f(r['pct'] * 100, 0)} %)")
        rows.append(line)
    print(table(["Architecture"] + [b for b, _ in behaviors], rows))

    print("\n## 6. Simulation par nombre d'abonnés (architectures retenues, comportement moyen, sans gratuits)\n")
    for a in FINALISTS:
        rows = []
        for subs in (100, 500, 1000, 5000, 10000):
            hours = subs * avg_min / 60
            sh = self_host_eur_per_hour(hours) if a.startswith("C1") else 0.0
            voice_h = eur(arch_costs(a, PROFILS[PRUDENT], sh)["total"])
            r = pricing(9.99, 0)
            revenue = subs * (9.99 / 1.2)
            costs = subs * (r["fees"] + NON_VOICE_EUR) + hours * voice_h
            rows.append([f"{subs:,}".replace(",", " "), f(hours, 0), e(voice_h, 3), e(revenue, 0), e(costs, 0), e(revenue - costs, 0), f((revenue - costs) / revenue * 100, 0) + " %"])
        print(f"### {a}\n")
        print(table(["Abonnés", "Heures de voix / mois", "Coût / heure", "CA HT", "Coûts (IA, Stripe, infra)", "Marge brute", "Marge %"], rows) + "\n")

    print("## 7. Avec les utilisateurs gratuits (9,99 €, abonné au comportement moyen)\n")
    print(f"Un gratuit : {e(FREE_EUR)} hors voix (étude précédente) + {FREE_VOICE_MIN} min d'appel découverte par mois (hypothèse). "
          "Charges fixes web et base : 300 €/mois (hypothèse). Résultat avant cotisations, impôt, marketing et support.\n")
    for a in FINALISTS:
        rows = []
        for conv in (0.02, 0.05, 0.10, 0.15):
            for subs in (100, 1000, 10000):
                free = subs * (1 - conv) / conv
                hours = subs * avg_min / 60 + free * FREE_VOICE_MIN / 60
                sh = self_host_eur_per_hour(hours) if a.startswith("C1") else 0.0
                voice_h = eur(arch_costs(a, PROFILS[PRUDENT], sh)["total"])
                r = pricing(9.99, NON_VOICE_EUR + voice_h * avg_min / 60)
                free_cost = FREE_EUR + voice_h * FREE_VOICE_MIN / 60
                result = subs * r["margin"] - free * free_cost - 300
                rows.append([f"{int(conv * 100)} %", f"{subs:,}".replace(",", " "), f"{int(free):,}".replace(",", " "), e(free_cost), e(result, 0)])
        print(f"### {a}\n")
        print(table(["Conversion", "Abonnés", "Gratuits", "Coût d'un gratuit", "Résultat mensuel"], rows) + "\n")

    print("## 7 bis. Part maximale d'abonnés qui pratiquent réellement 2 h tous les jours\n")
    print("Les autres abonnés suivent la répartition moyenne (sans le groupe à 2 h). Marge brute visée sur l'ensemble des abonnés, "
          "gratuits non compris.\n")
    rest = [(s_ / 0.95, m, d) for s_, m, d in PREMIUM_MIX[:-1]]
    rest_min = sum(s_ * m * d for s_, m, d in rest)
    rows = []
    for a in FINALISTS:
        line = [a]
        for subs in (1000, 10000):
            for target in (0.0, 0.30, 0.50):
                best = None
                for share in [x / 100 for x in range(0, 101)]:
                    minutes = (1 - share) * rest_min + share * 3600
                    sh = self_host_eur_per_hour(subs * minutes / 60) if a.startswith("C1") else 0.0
                    voice_h = eur(arch_costs(a, PROFILS[PRUDENT], sh)["total"])
                    r = pricing(9.99, NON_VOICE_EUR + voice_h * minutes / 60)
                    if r["pct"] >= target: best = share
                    else: break
                line.append("aucune" if best is None else f"{int(best * 100)} %")
        rows.append(line)
    print(table(["Architecture", "1 000 ab. : marge ≥ 0", "≥ 30 %", "≥ 50 %", "10 000 ab. : marge ≥ 0", "≥ 30 %", "≥ 50 %"], rows))

    print("\n## 7 ter. Variante : corrections groupées par 3 répliques (même correcteur, rendu quelques secondes plus tard)\n")
    rows = []
    for a in FINALISTS:
        base = arch_costs(a, PROFILS[PRUDENT], sh_ref)["total"]
        H["corrections_batch"] = 3
        grouped = arch_costs(a, PROFILS[PRUDENT], sh_ref)["total"]
        H["corrections_batch"] = 1
        rows.append([a, f(base, 3), f(grouped, 3), e(eur(base) * 60), e(eur(grouped) * 60)])
    print(table(["Architecture", "USD / h (actuel)", "USD / h (groupées)", "2 h/jour (actuel)", "2 h/jour (groupées)"], rows))
    print("\n## 8. Ce que l'abonnement peut payer par heure de conversation\n")
    net = pricing(9.99, NON_VOICE_EUR)["margin"]
    rows = [[label, e(net / (m * 30 / 60), 3), e(net * 0.5 / (m * 30 / 60), 3)] for label, m in (("30 min/jour", 30), ("1 h/jour", 60), ("2 h/jour", 120))]
    print(table(["Usage réel", "Coût max / heure (marge nulle)", "Coût max / heure (marge 50 %)"], rows))

if __name__ == "__main__":
    main()
