"""
Génère le jeu de démonstration de LeadGuard : 300 leads 100 % fictifs.

- Aucune donnée personnelle réelle : prénoms et noms tirés au hasard dans des
  listes courantes, numéros et emails construits aléatoirement, adresses IP
  prises dans les plages réservées à la documentation (RFC 5737), URL de
  formulaires sur le domaine réservé « .example ».
- Des anomalies sont injectées volontairement (emails invalides ou jetables,
  téléphones invalides, doublons, consentement incomplet, robots, leads anciens,
  codes postaux hors zone) pour que les règles de contrôle aient de quoi travailler.
- La graine est fixe : le jeu est identique à chaque exécution.

Sorties :
  data/leads_demo.json   le jeu complet (meta + historique + leads)
  data/leads_demo.csv    le même jeu, à plat, au format d'import de l'outil
  data/leads_demo.js     le même JSON exposé en variable globale, pour que
                         index.html fonctionne aussi ouvert en local (file://)

Usage : python3 scripts/generate_leads.py
"""

import csv
import json
import random
from datetime import datetime, timedelta
from pathlib import Path

random.seed(20261202)

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

# Date de référence de la démo : les règles de fraîcheur se calculent par
# rapport à elle, pour que la démo donne le même résultat quel que soit le jour.
REF = datetime(2026, 12, 2, 9, 0, 0)

PRENOMS = [
    "Julie", "Thomas", "Camille", "Nicolas", "Sarah", "Julien", "Laura", "Maxime",
    "Manon", "Antoine", "Chloé", "Hugo", "Léa", "Lucas", "Emma", "Romain",
    "Inès", "Mathieu", "Clara", "Alexandre", "Pauline", "Kevin", "Marine",
    "Yanis", "Sophie", "Karim", "Amandine", "Bastien", "Nadia", "Olivier",
    "Élodie", "Mehdi", "Céline", "Florian", "Aïcha", "Damien", "Justine", "Paul",
]
NOMS = [
    "Martin", "Bernard", "Dubois", "Durand", "Leroy", "Moreau", "Simon",
    "Laurent", "Lefebvre", "Michel", "Garcia", "David", "Bertrand", "Roux",
    "Vincent", "Fournier", "Morel", "Girard", "Andre", "Mercier", "Dupont",
    "Lambert", "Bonnet", "Francois", "Martinez", "Legrand", "Garnier", "Faure",
    "Rousseau", "Blanc", "Guerin", "Muller", "Henry", "Roussel", "Nicolas",
]
DOMAINES = ["gmail.com", "orange.fr", "free.fr", "laposte.net", "hotmail.fr",
            "sfr.fr", "outlook.fr", "yahoo.fr", "wanadoo.fr", "icloud.com"]
JETABLES = ["yopmail.com", "mailinator.com", "10minutemail.com",
            "guerrillamail.com", "trashmail.com", "jetable.org"]

# Thématiques : prix de vente moyen fictif, part du volume, type
THEMATIQUES = {
    "Défiscalisation":       {"prix": 45, "poids": 40, "type": "B2C"},
    "Immobilier":            {"prix": 32, "poids": 55, "type": "B2C"},
    "Crédit":                {"prix": 26, "poids": 50, "type": "B2C"},
    "Assurance":             {"prix": 18, "poids": 50, "type": "B2C"},
    "Travaux":               {"prix": 24, "poids": 40, "type": "B2C"},
    "Habitat":               {"prix": 21, "poids": 35, "type": "B2C"},
    "Création de site web":  {"prix": 60, "poids": 15, "type": "B2B"},
    "Standard téléphonique": {"prix": 55, "poids": 15, "type": "B2B"},
}

IDF = ["75", "77", "78", "91", "92", "93", "94", "95"]
SUD_GRANDES_VILLES = ["13", "69", "33", "31", "06", "34", "44", "59", "67", "35"]
TOUS = IDF + SUD_GRANDES_VILLES + ["21", "29", "38", "45", "49", "51", "57",
                                   "63", "64", "76", "80", "83", "84", "86"]

# Clients fictifs : aucun nom de vrai client
CLIENTS = [
    {"id": "immo_a", "nom": "Client Immo A", "thematiques": ["Immobilier", "Défiscalisation"],
     "departements": IDF, "plafond_quotidien": 50, "format": "API JSON",
     "endpoint": "https://api.client-immo-a.example/v2/leads", "auth": "Bearer token",
     "mapping": {"prenom": "first_name", "nom": "last_name", "email": "email",
                 "telephone": "phone_number", "code_postal": "zip",
                 "thematique": "product", "consentement.horodatage": "optin_date"}},
    {"id": "credit_b", "nom": "Courtier Crédit B", "thematiques": ["Crédit"],
     "departements": TOUS, "plafond_quotidien": 40, "format": "Webhook",
     "endpoint": "https://hooks.courtier-credit-b.example/inbound", "auth": "Clé API (en-tête X-Api-Key)",
     "mapping": {"prenom": "firstname", "nom": "lastname", "email": "mail",
                 "telephone": "tel", "code_postal": "cp",
                 "consentement.horodatage": "consent_at", "consentement.url_formulaire": "consent_url"}},
    {"id": "assur_c", "nom": "Assureur C", "thematiques": ["Assurance"],
     "departements": SUD_GRANDES_VILLES + IDF, "plafond_quotidien": 35, "format": "API JSON",
     "endpoint": "https://partenaires.assureur-c.example/api/prospects", "auth": "OAuth2 (token 24 h)",
     "mapping": {"prenom": "prenom", "nom": "nom", "email": "email",
                 "telephone": "mobile", "code_postal": "code_postal",
                 "consentement.horodatage": "date_optin", "consentement.texte_affiche": "mention_optin"}},
    {"id": "reno_d", "nom": "Rénovation D", "thematiques": ["Travaux", "Habitat"],
     "departements": TOUS, "plafond_quotidien": 50, "format": "CSV par email",
     "endpoint": "leads@renovation-d.example", "auth": "Destinataire autorisé",
     "mapping": {"prenom": "Prénom", "nom": "Nom", "email": "Email",
                 "telephone": "Téléphone", "code_postal": "Code postal", "thematique": "Projet"}},
    {"id": "pro_e", "nom": "Services Pro E", "thematiques": ["Création de site web", "Standard téléphonique"],
     "departements": TOUS, "plafond_quotidien": 25, "format": "API JSON",
     "endpoint": "https://crm.services-pro-e.example/api/v1/contacts", "auth": "Bearer token",
     "mapping": {"prenom": "contact_firstname", "nom": "contact_lastname", "email": "contact_email",
                 "telephone": "contact_phone", "code_postal": "company_zip", "thematique": "need"}},
]
CLIENT_PAR_THEME = {t: c for c in CLIENTS for t in c["thematiques"]}

SITES = {
    "Défiscalisation": ["simulateur-defisc.example", "loi-pinel-info.example"],
    "Immobilier": ["projet-immo-neuf.example", "achat-appartement.example"],
    "Crédit": ["comparateur-pret.example", "rachat-credit-info.example"],
    "Assurance": ["devis-assurance.example", "mutuelle-comparatif.example"],
    "Travaux": ["devis-renovation.example", "isolation-maison.example"],
    "Habitat": ["pompe-chaleur-info.example", "panneaux-solaires.example"],
    "Création de site web": ["agence-site-pro.example"],
    "Standard téléphonique": ["standard-entreprise.example"],
}

TEXTE_CONSENTEMENT = (
    "En cochant cette case, j'accepte d'être contacté(e) par téléphone et par email "
    "par {client} au sujet de mon projet {theme}. Je peux retirer mon consentement à tout moment."
)

# Plages d'IP réservées à la documentation : jamais attribuées à une vraie machine
IP_PLAGES = ["192.0.2.", "198.51.100.", "203.0.113."]


def strip_accents(s):
    table = str.maketrans("àâäéèêëîïôöùûüçÉÈÀÎÏ", "aaaeeeeiioouuucEEAII")
    return s.translate(table)


def email_pour(prenom, nom):
    base = strip_accents(f"{prenom}.{nom}").lower().replace(" ", "")
    style = random.random()
    if style < 0.4:
        local = base
    elif style < 0.7:
        local = f"{base}{random.randint(1, 99)}"
    elif style < 0.85:
        local = strip_accents(f"{prenom[0]}{nom}").lower()
    else:
        local = strip_accents(f"{prenom}{random.randint(1970, 2004)}").lower()
    return f"{local}@{random.choice(DOMAINES)}"


def telephone_valide():
    if random.random() < 0.82:
        prefixe = random.choice(["06", "07"])
    else:
        prefixe = random.choice(["01", "02", "03", "04", "05", "09"])
    chiffres = prefixe + "".join(str(random.randint(0, 9)) for _ in range(8))
    style = random.random()
    if style < 0.45:
        return " ".join(chiffres[i:i + 2] for i in range(0, 10, 2))
    if style < 0.75:
        return chiffres
    if style < 0.9:
        return "+33" + chiffres[1:]
    return ".".join(chiffres[i:i + 2] for i in range(0, 10, 2))


def telephone_invalide():
    return random.choice([
        "06 12 34 56",                     # trop court
        "0" + str(random.randint(100000000, 999999999))[:8],  # 9 chiffres
        "08 92 " + " ".join(f"{random.randint(0, 99):02d}" for _ in range(3)),  # numéro surtaxé
        "00 00 00 00 00",
        "12345",
        "+44 7700 900" + f"{random.randint(100, 999)}",  # étranger
        "06 11 11 11 11 1",
    ])


def email_invalide(prenom, nom):
    base = strip_accents(f"{prenom}.{nom}").lower()
    return random.choice([
        f"{base}@{random.choice(JETABLES)}",
        f"{base}@{random.choice(JETABLES)}",
        f"{base}@gmail",
        f"{base}gmail.com",
        f"{base}@@orange.fr",
        f"{base}@ free.fr",
        f"{base}@gmial.com",
    ])


def code_postal(depts):
    d = random.choice(depts)
    if d == "75":
        return f"750{random.randint(1, 20):02d}"
    return f"{d}{random.choice(['000', '100', '200', '300', '400', '500', '600', '700'])}"


def consentement(client, theme, site, horodatage):
    return {
        "horodatage": horodatage.isoformat(timespec="seconds"),
        "url_formulaire": f"https://{site}/formulaire",
        "texte_affiche": TEXTE_CONSENTEMENT.format(client=client["nom"], theme=theme.lower()),
        "ip": random.choice(IP_PLAGES) + str(random.randint(1, 254)),
        "case_cochee": True,
    }


def lead_de_base(i, theme):
    client = CLIENT_PAR_THEME[theme]
    prenom = random.choice(PRENOMS)
    nom = random.choice(NOMS)
    # 90 % des leads ont moins de 40 h, le reste est un peu plus ancien
    if random.random() < 0.9:
        age_h = random.uniform(0.2, 40)
    else:
        age_h = random.uniform(40, 47)
    date = REF - timedelta(hours=age_h)
    site = random.choice(SITES[theme])
    prix = THEMATIQUES[theme]["prix"]
    return {
        "id": f"LD-{i:05d}",
        "date_creation": date.isoformat(timespec="seconds"),
        "thematique": theme,
        "site_source": site,
        "prenom": prenom,
        "nom": nom,
        "email": email_pour(prenom, nom),
        "telephone": telephone_valide(),
        "code_postal": code_postal(client["departements"]),
        "consentement": consentement(client, theme, site, date - timedelta(seconds=random.randint(1, 20))),
        "temps_remplissage_sec": random.randint(14, 140),
        "client_cible": client["nom"],
        "cout_acquisition": round(prix * random.uniform(0.25, 0.42), 2),
        "_anomalie": None,
    }


def main():
    themes = []
    for t, cfg in THEMATIQUES.items():
        themes += [t] * cfg["poids"]
    random.shuffle(themes)
    assert len(themes) == 300

    leads = [lead_de_base(i + 1, t) for i, t in enumerate(themes)]
    n = len(leads)
    indices = list(range(n))
    random.shuffle(indices)
    cursor = 0

    def prendre(k):
        nonlocal cursor
        sel = indices[cursor:cursor + k]
        cursor += k
        return sel

    # ~8 % emails invalides ou jetables
    for i in prendre(24):
        leads[i]["email"] = email_invalide(leads[i]["prenom"], leads[i]["nom"])
        leads[i]["_anomalie"] = "email"
    # ~6 % téléphones invalides
    for i in prendre(18):
        leads[i]["telephone"] = telephone_invalide()
        leads[i]["_anomalie"] = "telephone"
    # ~5 % consentement absent ou incomplet
    for k, i in enumerate(prendre(15)):
        mode = k % 4
        if mode == 0:
            leads[i]["consentement"] = None
        elif mode == 1:
            leads[i]["consentement"]["case_cochee"] = False
        elif mode == 2:
            leads[i]["consentement"]["url_formulaire"] = ""
        else:
            leads[i]["consentement"]["texte_affiche"] = ""
            leads[i]["consentement"]["horodatage"] = ""
        leads[i]["_anomalie"] = "consentement"
    # ~3 % robots
    absurdes = [("Test", "Test"), ("Azerty", "Qsdf"), ("Aaaa", "Aaaa"), ("Xxx", "Xxx"), ("Toto", "Test")]
    for k, i in enumerate(prendre(9)):
        if k % 2 == 0:
            leads[i]["temps_remplissage_sec"] = random.choice([1, 1, 2, 2])
        else:
            p, nm = absurdes[k % len(absurdes)]
            leads[i]["prenom"], leads[i]["nom"] = p, nm
            leads[i]["email"] = f"{p.lower()}{random.randint(1, 999)}@gmail.com"
            leads[i]["temps_remplissage_sec"] = random.randint(4, 9)
        leads[i]["_anomalie"] = "robot"
    # Quelques leads de plus de 72 h
    for i in prendre(6):
        d = REF - timedelta(hours=random.uniform(74, 120))
        leads[i]["date_creation"] = d.isoformat(timespec="seconds")
        if leads[i]["consentement"]:
            leads[i]["consentement"]["horodatage"] = (d - timedelta(seconds=8)).isoformat(timespec="seconds")
        leads[i]["_anomalie"] = "ancien"
    # Quelques codes postaux hors zone du client (clients à zone restreinte)
    hors_zone = [i for i in indices[cursor:] if CLIENT_PAR_THEME[leads[i]["thematique"]]["id"] in ("immo_a", "assur_c")][:8]
    cursor_set = set(hors_zone)
    for i in hors_zone:
        leads[i]["code_postal"] = code_postal(["21", "29", "63", "86", "51"])
        leads[i]["_anomalie"] = "zone"
    restants = [i for i in indices[cursor:] if i not in cursor_set]
    # Remplissages rapides mais plausibles (signal faible, pas bloquant)
    for i in restants[:22]:
        leads[i]["temps_remplissage_sec"] = random.randint(4, 9)
    # IP non capturée sur quelques consentements (signal faible)
    for i in restants[22:34]:
        if leads[i]["consentement"]:
            leads[i]["consentement"]["ip"] = ""
    restants = restants[34:]

    # ~7 % doublons : même email ou même téléphone, même client, dans le lot
    dup_cibles = restants[:21]
    sources = restants[21:]
    for k, i in enumerate(dup_cibles):
        client = leads[i]["client_cible"]
        candidats = [j for j in sources if leads[j]["client_cible"] == client]
        if not candidats:
            continue
        j = random.choice(candidats)
        # Le doublon arrive après l'original
        d_orig = datetime.fromisoformat(leads[j]["date_creation"])
        d_dup = d_orig + timedelta(hours=random.uniform(0.5, 20))
        if d_dup > REF - timedelta(minutes=5):
            d_dup = d_orig + (REF - d_orig) * random.uniform(0.3, 0.9)
        leads[i]["date_creation"] = d_dup.isoformat(timespec="seconds")
        if leads[i]["consentement"]:
            leads[i]["consentement"]["horodatage"] = (d_dup - timedelta(seconds=9)).isoformat(timespec="seconds")
        leads[i]["thematique"] = leads[j]["thematique"]
        if k % 2 == 0:
            leads[i]["email"] = leads[j]["email"]
            leads[i]["prenom"], leads[i]["nom"] = leads[j]["prenom"], leads[j]["nom"]
        else:
            leads[i]["telephone"] = leads[j]["telephone"].replace(" ", "")
        leads[i]["_anomalie"] = "doublon"

    leads.sort(key=lambda l: l["date_creation"])
    for k, l in enumerate(leads):
        l["id"] = f"LD-{k + 1:05d}"

    # Historique des leads déjà livrés (pour la règle des 30 jours) :
    # quelques leads du lot reprennent un contact livré il y a 10 à 45 jours.
    historique_livres = []
    candidats = [l for l in leads if l["_anomalie"] is None]
    random.shuffle(candidats)
    for k, l in enumerate(candidats[:8]):
        jours = [12, 18, 25, 28, 35, 41, 44, 22][k]
        historique_livres.append({
            "email": l["email"],
            "telephone": l["telephone"],
            "client": l["client_cible"],
            "date_livraison": (REF - timedelta(days=jours)).isoformat(timespec="seconds"),
        })
        l["_anomalie"] = "doublon_historique" if jours <= 30 else None

    # Historique hebdomadaire sur 7 semaines passées (la semaine en cours est
    # calculée en direct dans l'outil à partir de l'analyse du lot).
    semaines = []
    lundi_courant = REF - timedelta(days=REF.weekday())
    tendance_litige = {
        "Défiscalisation": [3.8, 4.0, 4.6, 5.1, 5.9, 6.8, 7.6],
        "Immobilier": [4.1, 3.9, 4.2, 3.8, 4.0, 3.7, 3.9],
        "Crédit": [5.2, 5.0, 4.9, 5.3, 4.8, 4.6, 4.7],
        "Assurance": [3.1, 3.3, 3.0, 2.9, 3.2, 3.0, 2.8],
        "Travaux": [6.0, 5.8, 5.5, 5.4, 5.1, 5.0, 4.8],
        "Habitat": [5.5, 5.6, 5.2, 5.4, 5.0, 5.1, 5.3],
        "Création de site web": [2.0, 2.4, 1.8, 2.2, 2.1, 1.9, 2.0],
        "Standard téléphonique": [2.5, 2.2, 2.6, 2.4, 2.3, 2.1, 2.2],
    }
    taux_transfo = {
        "Défiscalisation": 0.09, "Immobilier": 0.12, "Crédit": 0.15, "Assurance": 0.19,
        "Travaux": 0.17, "Habitat": 0.14, "Création de site web": 0.11, "Standard téléphonique": 0.13,
    }
    for w in range(7, 0, -1):
        lundi = lundi_courant - timedelta(weeks=w)
        idx = 7 - w
        par_theme = {}
        volume_global = random.uniform(0.9, 1.04)
        for t, cfg in THEMATIQUES.items():
            generes = round(cfg["poids"] * volume_global * random.uniform(0.9, 1.1))
            taux_rejet = random.uniform(0.27, 0.34)
            rejetes = round(generes * taux_rejet)
            # le reste : livrés, sauf ~6 % mis en vérification ou au-delà du plafond client
            livres = round(generes * (1 - taux_rejet - 0.06))
            cout = round(generes * cfg["prix"] * random.uniform(0.31, 0.36), 2)
            par_theme[t] = {
                "generes": generes,
                "livres": livres,
                "rejetes": rejetes,
                "cout_acquisition": cout,
                "chiffre_affaires": round(livres * cfg["prix"], 2),
                "taux_litige": tendance_litige[t][idx],
                "taux_transformation": round(taux_transfo[t] * random.uniform(0.9, 1.1), 3),
            }
        semaines.append({"semaine": lundi.strftime("%Y-%m-%d"), "par_thematique": par_theme})

    meta = {
        "description": "Jeu de démonstration LeadGuard. Données 100 % fictives générées par scripts/generate_leads.py.",
        "date_reference": REF.isoformat(timespec="seconds"),
        "graine": 20261202,
        "nb_leads": len(leads),
        "prix_vente": {t: c["prix"] for t, c in THEMATIQUES.items()},
        "taux_transformation": taux_transfo,
        "domaines_jetables": JETABLES,
    }

    # On retire le marqueur interne « _anomalie » de l'export : l'outil doit
    # retrouver les anomalies lui-même. On le garde dans un fichier séparé
    # pour vérifier que les règles détectent bien ce qui a été injecté.
    verite = {l["id"]: l.pop("_anomalie") for l in leads}

    jeu = {"meta": meta, "clients": CLIENTS, "historique_livres": historique_livres,
           "historique_semaines": semaines, "leads": leads}

    (DATA / "leads_demo.json").write_text(json.dumps(jeu, ensure_ascii=False, indent=1), encoding="utf-8")
    (DATA / "leads_demo.js").write_text(
        "// Généré par scripts/generate_leads.py : ne pas modifier à la main.\n"
        "window.LEADGUARD_DATA = " + json.dumps(jeu, ensure_ascii=False) + ";\n", encoding="utf-8")
    (DATA / "anomalies_injectees.json").write_text(json.dumps(verite, ensure_ascii=False, indent=1), encoding="utf-8")

    colonnes = ["id", "date_creation", "thematique", "site_source", "prenom", "nom", "email",
                "telephone", "code_postal", "consentement_horodatage", "consentement_url_formulaire",
                "consentement_texte_affiche", "consentement_ip", "consentement_case_cochee",
                "temps_remplissage_sec", "client_cible", "cout_acquisition"]
    with open(DATA / "leads_demo.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(colonnes)
        for l in leads:
            c = l["consentement"] or {}
            w.writerow([l["id"], l["date_creation"], l["thematique"], l["site_source"], l["prenom"],
                        l["nom"], l["email"], l["telephone"], l["code_postal"],
                        c.get("horodatage", ""), c.get("url_formulaire", ""), c.get("texte_affiche", ""),
                        c.get("ip", ""), ("oui" if c.get("case_cochee") else "non") if c else "",
                        l["temps_remplissage_sec"], l["client_cible"], l["cout_acquisition"]])

    compte = {}
    for v in verite.values():
        compte[v or "aucune"] = compte.get(v or "aucune", 0) + 1
    print(f"{len(leads)} leads générés. Anomalies injectées : {compte}")


if __name__ == "__main__":
    main()
