# LeadGuard : contrôle qualité et livraison des leads

Prototype réalisé par Enzo Kouokam pour Edilead, dans le cadre d'une candidature au poste de chargé de back-office et de projets automatisation & IA.

**Démo en ligne : https://kenzo-kouokam.github.io/edilead-leadguard-poc/**
(ajoutez `?demo=1` à l'adresse pour lancer la démo automatiquement)

> Prototype non officiel, réalisé dans le cadre d'une candidature. Données fictives.

## Le problème

Chez un générateur de leads, le lead est le produit. Un lead invalide, en doublon ou sans preuve de consentement devient un litige : marge perdue, risque juridique, client qui part. Depuis le 11 août 2026, le consentement préalable est obligatoire pour le démarchage téléphonique B2C : la preuve de consentement devient un contrôle bloquant.

Trois douleurs concrètes :

1. **Contrôler chaque lead avant livraison** (qualité et RGPD).
2. **Livrer les leads aux clients par API**, et réparer vite quand une API casse (token expiré, champ renommé, serveur en panne).
3. **Produire le reporting du lundi** sans extraction manuelle.

## La solution, en 4 écrans

| Écran | Ce qu'il montre |
|---|---|
| **Contrôle** | 300 leads fictifs passent 7 règles (email, téléphone, doublon sur 30 jours, preuve de consentement, fraîcheur, robot, cohérence géographique). Score de 0 à 100, statut OK / À vérifier / Rejeté avec la raison. Curseur de seuil, filtres, fiche détail, import CSV. |
| **Livraison** | Routage par client (thématiques, zone, plafond quotidien), correspondance des champs, payload JSON, codes 200/400/401/500, nouvelles tentatives espacées (2 s, 4 s, 8 s), file d'attente, journal horodaté, réparation puis rejeu. |
| **Reporting** | KPI de la semaine (leads générés et livrés, taux de rejet, CPL, chiffre d'affaires, marge, litige, transformation), 8 semaines d'historique, marge par client, top 3 des raisons de rejet, alertes, aperçu de l'email du lundi, export CSV. |
| **Feuille de route** | Architecture cible, 3 workflows n8n importables, feuille de route IA, encart RGPD. |

Le bouton **« Lancer la démo »** enchaîne tout en une trentaine de secondes.

## Lancer le projet

Aucune installation : c'est un site statique, sans CDN (Chart.js est inclus dans `vendor/`).

- **En ligne** : l'URL GitHub Pages ci-dessus.
- **En local, hors ligne** : ouvrir `index.html` dans un navigateur (double-clic). Les données sont chargées depuis `data/leads_demo.js`, ce qui évite les blocages `file://`.
- **Serveur local** (optionnel) : `python3 -m http.server 8000` puis http://localhost:8000.

Régénérer les données et les workflows :

```bash
python3 scripts/generate_leads.py         # data/leads_demo.json, .csv, .js
node scripts/verifier_regles.js           # vérifie que les règles retrouvent les anomalies injectées
python3 scripts/generer_workflows_n8n.py  # n8n/*.json
```

## Structure

```
index.html                  page unique, 4 écrans
css/style.css               palette inspirée d'edilead.com (rouge #E30613, ardoise #273038)
js/regles.js                moteur des 7 règles (fonctions pures, réutilisables dans un nœud Code n8n)
js/controle.js              écran Contrôle
js/livraison.js             écran Livraison (simulation des API clients)
js/reporting.js             écran Reporting
js/app.js                   onglets, état partagé, mode démo
data/                       jeu de démonstration généré (JSON, CSV, JS) + anomalies injectées
scripts/                    générateur de données, vérification des règles, générateur des workflows
n8n/                        3 workflows importables
vendor/chart.umd.min.js     Chart.js 4.4.1 (licence MIT)
```

## Ce qui est simulé, ce qui serait réel

| Élément | Dans le prototype | En production |
|---|---|---|
| Leads | 300 leads fictifs générés par script (graine fixe) | Webhook des formulaires des sites, ou lecture du back-office |
| Règles de contrôle | Exécutées dans le navigateur | Même code dans un nœud Code n8n (`n8n/nouveau_lead.json`) ou un service FastAPI |
| Doublons | Comparés au lot et à un petit historique fictif | Requête SQL paramétrée sur les livraisons des 30 derniers jours |
| API clients | Réponses simulées (200, 400, 401, 500), structures réelles | Appels HTTP réels, identifiants stockés dans n8n |
| Prix de vente, coûts, litiges, transformation | Fictifs | Back-office (SQL) et retours clients dans HubSpot |
| Email du lundi | Aperçu à l'écran | Envoyé par n8n chaque lundi à 7h (`n8n/reporting_lundi.json`) |
| Alertes API | Diagnostic à l'écran | Cron toutes les 15 minutes, alerte au-delà de 5 % d'erreurs (`n8n/alerte_api.json`) |

## Données et RGPD

Aucune donnée personnelle réelle : prénoms et noms tirés de listes courantes, numéros construits aléatoirement, adresses IP dans les plages réservées à la documentation (RFC 5737), URL de formulaires sur le domaine réservé `.example`. Les clients sont fictifs (« Client Immo A », « Courtier Crédit B »…). Aucun logo ni contenu d'Edilead n'est repris ; seule la palette de couleurs s'en inspire.

## Workflows n8n

Dans n8n : menu ⋯ en haut à droite, puis *Import from File*. Les identifiants (HubSpot, Postgres, SMTP, Slack, en-tête d'authentification du client) sont à créer dans *Credentials* : aucun secret n'est stocké dans les fichiers.

- `nouveau_lead.json` : Webhook → Postgres (doublon 30 jours) → Code (règles) → IF statut → HubSpot (contact) → API client, avec nouvelles tentatives, puis Wait 5 min, nouvelle tentative et alerte Slack. Les rejets créent une tâche de requalification dans HubSpot.
- `reporting_lundi.json` : Cron lundi 7h → Postgres (back-office) + API HubSpot (litiges) → Code (KPI) → Email.
- `alerte_api.json` : Cron 15 min → Postgres (taux d'erreur par client) → IF > 5 % → Slack + email au client.
