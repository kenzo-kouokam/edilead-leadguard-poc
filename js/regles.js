/* LeadGuard : moteur de règles de contrôle qualité.
 * Fonctions pures, sans dépendance : le même code peut tourner dans un nœud
 * « Code » de n8n ou dans un petit service Node.
 */
(function () {
  "use strict";

  var JETABLES_DEFAUT = ["yopmail.com", "mailinator.com", "10minutemail.com", "guerrillamail.com", "trashmail.com", "jetable.org"];
  var DOMAINES_MAL_ECRITS = { "gmial.com": "gmail.com", "gmal.com": "gmail.com", "hotmial.fr": "hotmail.fr", "orange.fe": "orange.fr", "yahou.fr": "yahoo.fr" };
  var NOMS_ROBOTS = ["test", "azerty", "qwerty", "aaaa", "xxx", "qsdf", "toto", "asdf", "abc"];

  // Libellés et niveaux des 7 règles (affichés dans l'interface)
  var REGLES = [
    { code: "email", nom: "Email valide", desc: "Format correct, domaine non jetable, pas de faute de frappe sur le domaine.", niveau: "bloquant" },
    { code: "telephone", nom: "Téléphone français valide", desc: "Mobile 06/07, fixe 01 à 05 ou 09. Normalisé au format +33.", niveau: "bloquant" },
    { code: "doublon", nom: "Doublon sur 30 jours", desc: "Même email ou même téléphone pour le même client : un lead exclusif ne se livre qu'une fois.", niveau: "bloquant" },
    { code: "consentement", nom: "Preuve de consentement", desc: "Horodatage, URL du formulaire, texte affiché, case cochée. Obligatoire depuis le 11 août 2026.", niveau: "bloquant" },
    { code: "fraicheur", nom: "Fraîcheur", desc: "Lead de moins de 48 h. Au-delà : à vérifier avant livraison.", niveau: "verifier" },
    { code: "robot", nom: "Robot suspect", desc: "Formulaire rempli en moins de 3 s, ou valeurs absurdes (« test », « azerty »).", niveau: "bloquant" },
    { code: "coherence", nom: "Cohérence géographique", desc: "Le code postal doit être dans la zone couverte par le client.", niveau: "verifier" }
  ];

  // Points retirés au score (100 au départ)
  var PENALITES = {
    email: 45, telephone: 40, doublon: 50, consentement: 60, robot: 55,
    fraicheur_48: 25, fraicheur_24: 10, coherence: 25,
    rapide: 20, fixe: 10, ip: 15
  };

  var HEURE = 3600 * 1000;
  var JOUR = 24 * HEURE;

  function normaliserTelephone(brut) {
    if (!brut) return null;
    var t = String(brut).replace(/[\s.\-()]/g, "");
    if (t.indexOf("+33") === 0) t = "0" + t.slice(3);
    else if (t.indexOf("0033") === 0) t = "0" + t.slice(4);
    if (!/^0[1-79]\d{8}$/.test(t)) return null;
    if (/^0(\d)\1{8}$/.test(t)) return null; // 06 66 66 66 66 et compagnie
    return "+33" + t.slice(1);
  }

  function verifierEmail(email, jetables) {
    var e = String(email || "").trim().toLowerCase();
    if (!e) return "Email absent";
    if (/\s/.test(e) || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e)) return "Email au format invalide (" + email + ")";
    var domaine = e.split("@")[1];
    if (jetables.indexOf(domaine) >= 0) return "Email jetable (" + domaine + ")";
    if (DOMAINES_MAL_ECRITS[domaine]) return "Domaine mal orthographié (" + domaine + " au lieu de " + DOMAINES_MAL_ECRITS[domaine] + ")";
    return null;
  }

  function dureeLisible(ms) {
    var h = Math.round(ms / HEURE);
    if (h < 48) return h + " h";
    return Math.round(ms / JOUR) + " j";
  }

  /* Prépare le contexte : index des clients, historique des leads déjà livrés. */
  function creerContexte(jeu) {
    var clients = {};
    (jeu.clients || []).forEach(function (c) { clients[c.nom] = c; });
    var ref = jeu.meta && jeu.meta.date_reference ? new Date(jeu.meta.date_reference) : new Date();
    return {
      ref: ref,
      clients: clients,
      jetables: (jeu.meta && jeu.meta.domaines_jetables) || JETABLES_DEFAUT,
      historique: (jeu.historique_livres || []).map(function (h) {
        return { email: String(h.email || "").toLowerCase(), tel: normaliserTelephone(h.telephone), client: h.client, date: new Date(h.date_livraison) };
      })
    };
  }

  /* Contrôle de tous les leads, dans l'ordre chronologique (pour les doublons).
   * Renvoie, pour chaque lead : score de base, contrôles, raisons.
   * Le statut final dépend du seuil : voir appliquerSeuil(). */
  function analyser(leads, ctx) {
    var tries = leads.slice().sort(function (a, b) { return String(a.date_creation).localeCompare(String(b.date_creation)); });
    var vus = {}; // "client|email:x" -> {id, date}
    return tries.map(function (lead) {
      var raisons = [];
      var controles = {};
      var score = 100;
      var date = new Date(lead.date_creation);
      var client = ctx.clients[lead.client_cible];

      function ajouter(code, niveau, texte, points) {
        raisons.push({ code: code, niveau: niveau, texte: texte, points: points });
        score -= points;
      }

      // 1. Email
      var errEmail = verifierEmail(lead.email, ctx.jetables);
      if (errEmail) ajouter("email", "bloquant", errEmail, PENALITES.email);
      controles.email = errEmail ? { ok: false, texte: errEmail } : { ok: true, texte: "Format et domaine valides" };

      // 2. Téléphone
      var tel = normaliserTelephone(lead.telephone);
      if (!tel) {
        ajouter("telephone", "bloquant", "Téléphone invalide (" + (lead.telephone || "vide") + ")", PENALITES.telephone);
        controles.telephone = { ok: false, texte: "Numéro non conforme au plan français : " + (lead.telephone || "vide") };
      } else if (/^\+33[1-59]/.test(tel)) {
        ajouter("telephone_fixe", "penalite", "Téléphone fixe (joignabilité plus faible)", PENALITES.fixe);
        controles.telephone = { ok: true, texte: "Fixe valide, normalisé " + tel, avertissement: true };
      } else {
        controles.telephone = { ok: true, texte: "Mobile valide, normalisé " + tel };
      }

      // 3. Doublon (même client, 30 jours, email ou téléphone)
      var email = String(lead.email || "").trim().toLowerCase();
      var doublon = null;
      var cles = [];
      if (email) cles.push("email:" + email);
      if (tel) cles.push("tel:" + tel);
      cles.forEach(function (k) {
        var precedent = vus[lead.client_cible + "|" + k];
        if (!doublon && precedent && date - precedent.date <= 30 * JOUR) {
          doublon = (k.indexOf("email") === 0 ? "même email" : "même téléphone") + " que " + precedent.id + " (" + dureeLisible(date - precedent.date) + " avant)";
        }
      });
      if (!doublon) {
        ctx.historique.forEach(function (h) {
          if (doublon || h.client !== lead.client_cible) return;
          var ecart = date - h.date;
          if (ecart < 0 || ecart > 30 * JOUR) return;
          if ((email && h.email === email) || (tel && h.tel === tel)) {
            doublon = "déjà livré à " + h.client + " il y a " + Math.round(ecart / JOUR) + " j";
          }
        });
      }
      if (doublon) ajouter("doublon", "bloquant", "Doublon : " + doublon, PENALITES.doublon);
      controles.doublon = doublon ? { ok: false, texte: "Doublon : " + doublon } : { ok: true, texte: "Aucun doublon pour ce client sur 30 jours" };
      cles.forEach(function (k) {
        var cle = lead.client_cible + "|" + k;
        if (!vus[cle]) vus[cle] = { id: lead.id, date: date };
      });

      // 4. Consentement (bloquant)
      var c = lead.consentement;
      var manque = [];
      if (!c) manque.push("aucune preuve");
      else {
        if (!c.horodatage) manque.push("horodatage");
        if (!c.url_formulaire) manque.push("URL du formulaire");
        if (!c.texte_affiche) manque.push("texte affiché");
        if (c.case_cochee !== true) manque.push("case non cochée");
      }
      if (manque.length) {
        ajouter("consentement", "bloquant", "Consentement incomplet : " + manque.join(", "), PENALITES.consentement);
        controles.consentement = { ok: false, texte: "Manquant : " + manque.join(", ") };
      } else {
        controles.consentement = { ok: true, texte: "Preuve complète, horodatée le " + new Date(c.horodatage).toLocaleString("fr-FR") };
        if (!c.ip) {
          ajouter("ip", "penalite", "IP du consentement non capturée", PENALITES.ip);
          controles.consentement.avertissement = true;
          controles.consentement.texte += " (IP non capturée)";
        }
      }

      // 5. Fraîcheur
      var age = ctx.ref - date;
      if (age > 48 * HEURE) {
        ajouter("fraicheur", "verifier", "Lead ancien : " + dureeLisible(age), PENALITES.fraicheur_48);
        controles.fraicheur = { ok: false, verifier: true, texte: "Reçu il y a " + dureeLisible(age) + " (seuil : 48 h)" };
      } else if (age > 24 * HEURE) {
        ajouter("fraicheur_24", "penalite", "Lead de plus de 24 h", PENALITES.fraicheur_24);
        controles.fraicheur = { ok: true, avertissement: true, texte: "Reçu il y a " + dureeLisible(age) };
      } else {
        controles.fraicheur = { ok: true, texte: "Reçu il y a " + dureeLisible(Math.max(age, 0)) };
      }

      // 6. Robot
      var t = Number(lead.temps_remplissage_sec);
      var nomsBas = [String(lead.prenom || "").toLowerCase(), String(lead.nom || "").toLowerCase()];
      var nomAbsurde = nomsBas.some(function (n) { return NOMS_ROBOTS.indexOf(n) >= 0 || /^(.)\1{2,}$/.test(n); });
      if (!isNaN(t) && t < 3) {
        ajouter("robot", "bloquant", "Robot suspect : formulaire rempli en " + t + " s", PENALITES.robot);
        controles.robot = { ok: false, texte: "Rempli en " + t + " s (minimum humain : 3 s)" };
      } else if (nomAbsurde) {
        ajouter("robot", "bloquant", "Robot suspect : nom absurde (« " + lead.prenom + " " + lead.nom + " »)", PENALITES.robot);
        controles.robot = { ok: false, texte: "Valeurs absurdes : « " + lead.prenom + " " + lead.nom + " »" };
      } else if (!isNaN(t) && t < 10) {
        ajouter("rapide", "penalite", "Remplissage rapide (" + t + " s)", PENALITES.rapide);
        controles.robot = { ok: true, avertissement: true, texte: "Rempli en " + t + " s : rapide mais plausible" };
      } else {
        controles.robot = { ok: true, texte: "Rempli en " + (isNaN(t) ? "?" : t) + " s" };
      }

      // 7. Cohérence géographique
      var cp = String(lead.code_postal || "").trim();
      var dept = cp.slice(0, 2);
      if (!/^\d{5}$/.test(cp)) {
        ajouter("coherence", "verifier", "Code postal invalide (" + (cp || "vide") + ")", PENALITES.coherence);
        controles.coherence = { ok: false, verifier: true, texte: "Code postal invalide" };
      } else if (client && client.departements.indexOf(dept) < 0) {
        ajouter("coherence", "verifier", "Code postal " + cp + " hors zone de " + client.nom, PENALITES.coherence);
        controles.coherence = { ok: false, verifier: true, texte: "Département " + dept + " non couvert par " + client.nom };
      } else {
        controles.coherence = { ok: true, texte: client ? "Département " + dept + " couvert par " + client.nom : "Client inconnu : zone non vérifiée" };
      }

      var bloquant = raisons.some(function (r) { return r.niveau === "bloquant"; });
      var aVerifier = raisons.some(function (r) { return r.niveau === "verifier"; });

      return {
        lead: lead,
        telNorm: tel,
        score: Math.max(0, score),
        bloquant: bloquant,
        aVerifier: aVerifier,
        raisons: raisons,
        controles: controles
      };
    });
  }

  /* Statut final en fonction du seuil choisi. */
  function appliquerSeuil(resultats, seuil) {
    resultats.forEach(function (r) {
      if (r.bloquant) r.statut = "Rejeté";
      else if (r.aVerifier) r.statut = "À vérifier";
      else if (r.score >= seuil) r.statut = "OK";
      else r.statut = "À vérifier";
      r.sousSeuil = !r.bloquant && !r.aVerifier && r.score < seuil;
    });
    return resultats;
  }

  /* Raison principale d'un lead, pour les filtres et le top des rejets. */
  function libelleRaison(code) {
    var map = {
      email: "Email invalide ou jetable", telephone: "Téléphone invalide", doublon: "Doublon",
      consentement: "Consentement incomplet", robot: "Robot suspect", fraicheur: "Lead de plus de 48 h",
      coherence: "Hors zone client", rapide: "Remplissage rapide", telephone_fixe: "Téléphone fixe",
      ip: "IP non capturée", fraicheur_24: "Lead de plus de 24 h", seuil: "Score sous le seuil"
    };
    return map[code] || code;
  }

  window.LeadGuardRegles = {
    REGLES: REGLES,
    PENALITES: PENALITES,
    normaliserTelephone: normaliserTelephone,
    verifierEmail: verifierEmail,
    creerContexte: creerContexte,
    analyser: analyser,
    appliquerSeuil: appliquerSeuil,
    libelleRaison: libelleRaison
  };
})();
