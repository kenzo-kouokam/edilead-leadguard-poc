"""
Génère les 3 workflows n8n importables (dossier n8n/).
Import dans n8n : menu ⋯ en haut à droite → Import from File.
Les identifiants (HubSpot, Postgres, SMTP, Slack) sont à créer dans n8n
(Credentials) : aucun secret n'est stocké dans ces fichiers.

Usage : python3 scripts/generer_workflows_n8n.py
"""
import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "n8n"
OUT.mkdir(exist_ok=True)


def nid(nom):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "leadguard/" + nom))


def noeud(nom, type_, version, x, y, params, **extra):
    n = {"parameters": params, "id": nid(nom), "name": nom, "type": type_, "typeVersion": version, "position": [x, y]}
    n.update(extra)
    return n


def lien(*cibles):
    return [[{"node": c, "type": "main", "index": 0} for c in cibles]]


def sorties(*branches):
    """Une liste par sortie (ex. IF : [vrai], [faux] ; erreur : [succès], [erreur])."""
    return [[{"node": c, "type": "main", "index": 0} for c in b] for b in branches]


def cond_string(gauche, op, droite=None):
    c = {"id": str(uuid.uuid4()), "leftValue": gauche, "operator": {"type": "string", "operation": op}}
    if droite is not None:
        c["rightValue"] = droite
    return c


def cond_number(gauche, op, droite):
    return {"id": str(uuid.uuid4()), "leftValue": gauche, "rightValue": droite,
            "operator": {"type": "number", "operation": op}}


def if_params(conditions):
    return {"conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "strict"},
                           "conditions": conditions, "combinator": "and"}, "options": {}}


CODE_REGLES = r"""// LeadGuard : les 7 règles de contrôle (même logique que le prototype web, js/regles.js)
const JETABLES = ['yopmail.com','mailinator.com','10minutemail.com','guerrillamail.com','trashmail.com','jetable.org'];
const ROBOTS = ['test','azerty','qwerty','aaaa','xxx','qsdf','toto','asdf'];
const ZONES = { 'Client Immo A': ['75','77','78','91','92','93','94','95'] }; // à lire depuis le back-office en production

function normTel(t) {
  t = String(t || '').replace(/[\s.\-()]/g, '');
  if (t.startsWith('+33')) t = '0' + t.slice(3);
  if (!/^0[1-79]\d{8}$/.test(t)) return null;
  return '+33' + t.slice(1);
}

return $input.all().map(item => {
  const l = item.json.body || item.json;
  const raisons = [];
  let score = 100;
  const add = (code, niveau, texte, pts) => { raisons.push({ code, niveau, texte }); score -= pts; };

  const email = String(l.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) add('email', 'bloquant', 'Email invalide', 45);
  else if (JETABLES.includes(email.split('@')[1])) add('email', 'bloquant', 'Email jetable', 45);

  const tel = normTel(l.telephone);
  if (!tel) add('telephone', 'bloquant', 'Téléphone invalide', 40);
  else if (/^\+33[1-59]/.test(tel)) add('telephone_fixe', 'penalite', 'Téléphone fixe', 10);

  // Doublon : vérifié par le nœud Postgres en amont (champ deja_livre_30j renvoyé par le back-office)
  if (l.deja_livre_30j) add('doublon', 'bloquant', 'Doublon sur 30 jours pour ce client', 50);

  const c = l.consentement || {};
  const manque = [];
  if (!c.horodatage) manque.push('horodatage');
  if (!c.url_formulaire) manque.push('URL');
  if (!c.texte_affiche) manque.push('texte affiché');
  if (c.case_cochee !== true) manque.push('case non cochée');
  if (manque.length) add('consentement', 'bloquant', 'Consentement incomplet : ' + manque.join(', '), 60);
  else if (!c.ip) add('ip', 'penalite', 'IP non capturée', 15);

  const ageH = (Date.now() - new Date(l.date_creation).getTime()) / 3600000;
  if (ageH > 48) add('fraicheur', 'verifier', 'Lead de plus de 48 h', 25);
  else if (ageH > 24) add('fraicheur_24', 'penalite', 'Lead de plus de 24 h', 10);

  const t = Number(l.temps_remplissage_sec);
  const absurde = [l.prenom, l.nom].some(n => ROBOTS.includes(String(n || '').toLowerCase()));
  if (t < 3 || absurde) add('robot', 'bloquant', 'Robot suspect', 55);
  else if (t < 10) add('rapide', 'penalite', 'Remplissage rapide', 20);

  const zone = ZONES[l.client_cible];
  if (zone && !zone.includes(String(l.code_postal || '').slice(0, 2))) add('coherence', 'verifier', 'Hors zone client', 25);

  const seuil = 70;
  score = Math.max(0, score);
  const statut = raisons.some(r => r.niveau === 'bloquant') ? 'Rejeté'
    : raisons.some(r => r.niveau === 'verifier') || score < seuil ? 'À vérifier' : 'OK';

  return { json: { ...l, telephone_normalise: tel, score_qualite: score, statut, raisons } };
});"""

CODE_KPI = r"""// Calcul des KPI de la semaine à partir du back-office (Postgres) et de HubSpot
const lignes = $('Postgres : leads de la semaine').all().map(i => i.json);
const hubspot = $('HubSpot : litiges déclarés').all().map(i => i.json);
const parTheme = {};
for (const l of lignes) {
  const t = parTheme[l.thematique] ||= { generes: 0, livres: 0, rejetes: 0, cout: 0, ca: 0, litiges: 0 };
  t.generes += 1;
  t.cout += Number(l.cout_acquisition);
  if (l.statut === 'Rejeté') t.rejetes += 1;
  if (l.livre) { t.livres += 1; t.ca += Number(l.prix_vente); }
}
for (const h of hubspot) {
  const theme = h.properties?.thematique;
  if (parTheme[theme]) parTheme[theme].litiges += 1;
}
const tot = Object.values(parTheme).reduce((a, t) => {
  for (const k of Object.keys(t)) a[k] = (a[k] || 0) + t[k];
  return a;
}, {});
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '0.0');
const alertes = Object.entries(parTheme)
  .filter(([, t]) => t.livres >= 5 && 100 * t.litiges / t.livres > 6)
  .map(([th, t]) => `Taux de litige en hausse sur ${th} : ${pct(t.litiges, t.livres)} %`);
const resume = [
  `${tot.generes} leads générés, ${tot.livres} livrés`,
  `Taux de rejet : ${pct(tot.rejetes, tot.generes)} %`,
  `CPL : ${(tot.cout / tot.generes).toFixed(2)} €`,
  `Chiffre d'affaires : ${Math.round(tot.ca)} € · marge : ${Math.round(tot.ca - tot.cout)} € (${pct(tot.ca - tot.cout, tot.ca)} %)`,
  `Taux de litige : ${pct(tot.litiges, tot.livres)} %`,
];
return [{ json: {
  objet: `[LeadGuard] Reporting hebdomadaire : ${tot.livres} leads livrés, marge ${pct(tot.ca - tot.cout, tot.ca)} %`,
  html: `<p>Bonjour,</p><ul>${resume.map(r => `<li>${r}</li>`).join('')}</ul>` +
        (alertes.length ? `<p><b>Alertes</b></p><ul>${alertes.map(a => `<li>${a}</li>`).join('')}</ul>` : ''),
  par_theme: parTheme,
} }];"""

SQL_SEMAINE = """-- Leads de la semaine écoulée (lundi → dimanche)
SELECT l.id, l.thematique, l.client_id, l.statut, l.cout_acquisition,
       p.prix_vente, (d.lead_id IS NOT NULL) AS livre
FROM leads l
JOIN prix_thematique p ON p.thematique = l.thematique
LEFT JOIN livraisons d ON d.lead_id = l.id AND d.code_http BETWEEN 200 AND 299
WHERE l.date_creation >= date_trunc('week', now()) - interval '7 days'
  AND l.date_creation <  date_trunc('week', now());"""

SQL_ERREURS = """-- Taux d'erreur des livraisons par client sur les 15 dernières minutes
SELECT c.nom AS client, c.email_technique,
       COUNT(*) AS envois,
       SUM(CASE WHEN d.code_http >= 400 THEN 1 ELSE 0 END) AS erreurs,
       ROUND(100.0 * SUM(CASE WHEN d.code_http >= 400 THEN 1 ELSE 0 END) / COUNT(*), 1) AS taux_erreur,
       MODE() WITHIN GROUP (ORDER BY d.code_http) FILTER (WHERE d.code_http >= 400) AS code_principal
FROM livraisons d
JOIN clients c ON c.id = d.client_id
WHERE d.envoye_le >= now() - interval '15 minutes'
GROUP BY c.nom, c.email_technique
HAVING COUNT(*) >= 5;"""

SQL_DOUBLON = """-- Requête paramétrée ($1, $2, $3) : pas de concaténation, donc pas d'injection SQL
-- Le lead a-t-il déjà été livré à ce client dans les 30 jours ?
SELECT EXISTS (
  SELECT 1 FROM leads l JOIN livraisons d ON d.lead_id = l.id AND d.code_http BETWEEN 200 AND 299
  WHERE l.client_cible = $1
    AND (lower(l.email) = lower($2) OR l.telephone_normalise = $3)
    AND l.date_creation >= now() - interval '30 days'
) AS deja_livre_30j;"""


def wf_nouveau_lead():
    nodes = [
        noeud("Webhook : nouveau lead", "n8n-nodes-base.webhook", 2, 0, 300,
              {"httpMethod": "POST", "path": "leadguard/nouveau-lead", "responseMode": "onReceived", "options": {}},
              webhookId=nid("webhook-nouveau-lead")),
        noeud("Postgres : doublon 30 jours", "n8n-nodes-base.postgres", 2.5, 220, 300,
              {"operation": "executeQuery", "query": SQL_DOUBLON,
               "options": {"queryReplacement": "={{ [$json.body.client_cible, $json.body.email, $json.body.telephone] }}"}}),
        noeud("Fusion lead + doublon", "n8n-nodes-base.code", 2, 440, 300,
              {"jsCode": "const lead = $('Webhook : nouveau lead').first().json.body;\nreturn [{ json: { ...lead, deja_livre_30j: $input.first().json.deja_livre_30j } }];"}),
        noeud("Code : règles de contrôle", "n8n-nodes-base.code", 2, 660, 300, {"jsCode": CODE_REGLES}),
        noeud("IF : statut OK ?", "n8n-nodes-base.if", 2, 880, 300,
              if_params([cond_string("={{ $json.statut }}", "equals", "OK")])),
        noeud("HubSpot : créer ou mettre à jour le contact", "n8n-nodes-base.httpRequest", 4.2, 1100, 200,
              {"method": "POST", "url": "https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert",
               "authentication": "predefinedCredentialType", "nodeCredentialType": "hubspotAppToken",
               "sendBody": True, "specifyBody": "json",
               "jsonBody": "={{ JSON.stringify({ inputs: [{ idProperty: 'email', id: $json.email, properties: { email: $json.email, firstname: $json.prenom, lastname: $json.nom, phone: $json.telephone_normalise, zip: $json.code_postal, thematique_lead: $json.thematique, score_qualite: $json.score_qualite, statut_leadguard: $json.statut, preuve_consentement: $json.consentement.horodatage + ' ' + $json.consentement.url_formulaire } }] }) }}",
               "options": {}}),
        noeud("API client : envoyer le lead", "n8n-nodes-base.httpRequest", 4.2, 1320, 200,
              {"method": "POST", "url": "={{ $('Code : règles de contrôle').item.json.endpoint_client || 'https://api.client-immo-a.example/v2/leads' }}",
               "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
               "sendBody": True, "specifyBody": "json",
               "jsonBody": "={{ JSON.stringify({ first_name: $('Code : règles de contrôle').item.json.prenom, last_name: $('Code : règles de contrôle').item.json.nom, email: $('Code : règles de contrôle').item.json.email, phone_number: $('Code : règles de contrôle').item.json.telephone_normalise, zip: $('Code : règles de contrôle').item.json.code_postal, optin_date: $('Code : règles de contrôle').item.json.consentement.horodatage, source: 'edilead', lead_id: $('Code : règles de contrôle').item.json.id }) }}",
               "options": {"timeout": 10000}},
              retryOnFail=True, maxTries=3, waitBetweenTries=2000, onError="continueErrorOutput"),
        noeud("Wait : 5 minutes", "n8n-nodes-base.wait", 1.1, 1540, 340,
              {"amount": 5, "unit": "minutes"}, webhookId=nid("wait-retry")),
        noeud("API client : nouvelle tentative", "n8n-nodes-base.httpRequest", 4.2, 1760, 340,
              {"method": "POST", "url": "={{ $('API client : envoyer le lead').params.url }}",
               "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
               "sendBody": True, "specifyBody": "json",
               "jsonBody": "={{ $('API client : envoyer le lead').params.jsonBody }}", "options": {}},
              onError="continueErrorOutput"),
        noeud("Alerte Slack : livraison en échec", "n8n-nodes-base.slack", 2.2, 1980, 420,
              {"select": "channel", "channelId": {"__rl": True, "value": "#alertes-livraison", "mode": "name"},
               "text": "=:rotating_light: Lead {{ $('Code : règles de contrôle').item.json.id }} non livré à {{ $('Code : règles de contrôle').item.json.client_cible }} après nouvelles tentatives. Code : {{ $json.error?.httpCode || 'inconnu' }}. Le lead reste en file d'attente.",
               "otherOptions": {}}),
        noeud("Requalification : créer une tâche HubSpot", "n8n-nodes-base.httpRequest", 4.2, 1100, 480,
              {"method": "POST", "url": "https://api.hubapi.com/crm/v3/objects/tasks",
               "authentication": "predefinedCredentialType", "nodeCredentialType": "hubspotAppToken",
               "sendBody": True, "specifyBody": "json",
               "jsonBody": "={{ JSON.stringify({ properties: { hs_task_subject: 'Requalifier le lead ' + $json.id + ' (' + $json.statut + ')', hs_task_body: $json.raisons.map(r => r.texte).join(' ; '), hs_task_type: 'CALL', hs_timestamp: new Date().toISOString() } }) }}",
               "options": {}}),
    ]
    connections = {
        "Webhook : nouveau lead": {"main": lien("Postgres : doublon 30 jours")},
        "Postgres : doublon 30 jours": {"main": lien("Fusion lead + doublon")},
        "Fusion lead + doublon": {"main": lien("Code : règles de contrôle")},
        "Code : règles de contrôle": {"main": lien("IF : statut OK ?")},
        "IF : statut OK ?": {"main": sorties(["HubSpot : créer ou mettre à jour le contact"], ["Requalification : créer une tâche HubSpot"])},
        "HubSpot : créer ou mettre à jour le contact": {"main": lien("API client : envoyer le lead")},
        "API client : envoyer le lead": {"main": sorties([], ["Wait : 5 minutes"])},
        "Wait : 5 minutes": {"main": lien("API client : nouvelle tentative")},
        "API client : nouvelle tentative": {"main": sorties([], ["Alerte Slack : livraison en échec"])},
    }
    return {"name": "LeadGuard : nouveau lead (contrôle, HubSpot, livraison)", "nodes": nodes,
            "connections": connections, "active": False, "settings": {"executionOrder": "v1", "timezone": "Europe/Paris"},
            "tags": [], "meta": {"note": "Prototype LeadGuard. Créer les identifiants HubSpot, Postgres, Slack et l'en-tête d'authentification du client dans n8n."}}


def wf_reporting():
    nodes = [
        noeud("Cron : lundi 7h", "n8n-nodes-base.scheduleTrigger", 1.2, 0, 300,
              {"rule": {"interval": [{"field": "cronExpression", "expression": "0 7 * * 1"}]}}),
        noeud("Postgres : leads de la semaine", "n8n-nodes-base.postgres", 2.5, 240, 200,
              {"operation": "executeQuery", "query": SQL_SEMAINE, "options": {}}),
        noeud("HubSpot : litiges déclarés", "n8n-nodes-base.httpRequest", 4.2, 240, 420,
              {"method": "POST", "url": "https://api.hubapi.com/crm/v3/objects/tickets/search",
               "authentication": "predefinedCredentialType", "nodeCredentialType": "hubspotAppToken",
               "sendBody": True, "specifyBody": "json",
               "jsonBody": "={{ JSON.stringify({ filterGroups: [{ filters: [{ propertyName: 'hs_pipeline_stage', operator: 'EQ', value: 'litige' }, { propertyName: 'createdate', operator: 'GTE', value: $now.minus({ days: 7 }).toMillis() }] }], properties: ['thematique', 'client', 'motif_litige'], limit: 100 }) }}",
               "options": {}}),
        noeud("Fusion des sources", "n8n-nodes-base.merge", 3, 480, 300, {"mode": "append"}),
        noeud("Code : calcul des KPI", "n8n-nodes-base.code", 2, 700, 300, {"mode": "runOnceForAllItems", "jsCode": CODE_KPI}),
        noeud("Email : rapport du lundi", "n8n-nodes-base.emailSend", 2.1, 920, 300,
              {"fromEmail": "reporting@entreprise.example", "toEmail": "direction-commerciale@entreprise.example",
               "subject": "={{ $json.objet }}", "emailFormat": "html", "html": "={{ $json.html }}", "options": {}}),
    ]
    connections = {
        "Cron : lundi 7h": {"main": lien("Postgres : leads de la semaine", "HubSpot : litiges déclarés")},
        "Postgres : leads de la semaine": {"main": lien("Fusion des sources")},
        "HubSpot : litiges déclarés": {"main": [[{"node": "Fusion des sources", "type": "main", "index": 1}]]},
        "Fusion des sources": {"main": lien("Code : calcul des KPI")},
        "Code : calcul des KPI": {"main": lien("Email : rapport du lundi")},
    }
    return {"name": "LeadGuard : reporting du lundi", "nodes": nodes, "connections": connections, "active": False,
            "settings": {"executionOrder": "v1", "timezone": "Europe/Paris"}, "tags": []}


def wf_alerte():
    nodes = [
        noeud("Cron : toutes les 15 minutes", "n8n-nodes-base.scheduleTrigger", 1.2, 0, 300,
              {"rule": {"interval": [{"field": "minutes", "minutesInterval": 15}]}}),
        noeud("Postgres : taux d'erreur par client", "n8n-nodes-base.postgres", 2.5, 240, 300,
              {"operation": "executeQuery", "query": SQL_ERREURS, "options": {}}),
        noeud("IF : taux d'erreur > 5 %", "n8n-nodes-base.if", 2, 480, 300,
              if_params([cond_number("={{ Number($json.taux_erreur) }}", "gt", 5)])),
        noeud("Slack : alerte interne", "n8n-nodes-base.slack", 2.2, 720, 200,
              {"select": "channel", "channelId": {"__rl": True, "value": "#alertes-livraison", "mode": "name"},
               "text": "=:warning: API {{ $json.client }} : {{ $json.taux_erreur }} % d'erreurs sur 15 min ({{ $json.erreurs }}/{{ $json.envois }}), code principal {{ $json.code_principal }}. 401 = token, 400 = format, 500 = panne client.",
               "otherOptions": {}}),
        noeud("Email : prévenir le client", "n8n-nodes-base.emailSend", 2.1, 720, 400,
              {"fromEmail": "integrations@entreprise.example", "toEmail": "={{ $json.email_technique }}",
               "subject": "=Incident de réception des leads ({{ $json.code_principal }})",
               "emailFormat": "text",
               "text": "=Bonjour,\n\nNous constatons {{ $json.taux_erreur }} % d'erreurs ({{ $json.code_principal }}) sur votre point de réception depuis 15 minutes. Les leads concernés sont conservés en file d'attente et seront renvoyés automatiquement dès le retour à la normale.\n\nL'équipe intégrations",
               "options": {}}),
    ]
    connections = {
        "Cron : toutes les 15 minutes": {"main": lien("Postgres : taux d'erreur par client")},
        "Postgres : taux d'erreur par client": {"main": lien("IF : taux d'erreur > 5 %")},
        "IF : taux d'erreur > 5 %": {"main": sorties(["Slack : alerte interne", "Email : prévenir le client"], [])},
    }
    return {"name": "LeadGuard : alerte API clients", "nodes": nodes, "connections": connections, "active": False,
            "settings": {"executionOrder": "v1", "timezone": "Europe/Paris"}, "tags": []}


for nom, wf in [("nouveau_lead.json", wf_nouveau_lead()), ("reporting_lundi.json", wf_reporting()), ("alerte_api.json", wf_alerte())]:
    (OUT / nom).write_text(json.dumps(wf, ensure_ascii=False, indent=2), encoding="utf-8")
    print("écrit", OUT / nom, len(wf["nodes"]), "nœuds")
