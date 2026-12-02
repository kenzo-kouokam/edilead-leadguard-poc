/* Écran 2 : routage et livraison par API (simulée dans le navigateur).
 * Les structures sont réelles (payload JSON, en-têtes, codes HTTP, file
 * d'attente, nouvelles tentatives espacées) ; seuls les serveurs des clients
 * sont simulés. Trois pannes typiques sont scénarisées :
 *   - Assureur C : le token OAuth2 expire en cours de journée (401) ;
 *   - Client Immo A : le client renomme « zip » en « postal_code » (400) ;
 *   - Courtier Crédit B : son serveur tombe quelques minutes (500).
 */
(function () {
  "use strict";
  var U = function () { return window.Controle.utils; };
  function $(id) { return document.getElementById(id); }

  var ATTENTES_S = [2, 4, 8];       // nouvelles tentatives : 2 s, 4 s, 8 s
  var ECHELLE_TEMPS = 0.06;         // accélération pour la démo (2 s affichées = 120 ms réelles)

  var S; // état de la livraison
  function etatInitial() {
    var clients = {};
    (LG.jeu.clients || []).forEach(function (c) {
      clients[c.id] = {
        cfg: c,
        mapping: JSON.parse(JSON.stringify(c.mapping)),
        reserve: 0, livres: 0, erreurs: 0, envois: 0,
        tokenRenouvele: false, mappingCorrige: false, panneTerminee: false,
        csv: []
      };
    });
    return {
      clients: clients, file: [], logs: [], enCours: false, termine: false,
      c: { livres: 0, c400: 0, c401: 0, c500: 0, reportes: 0 },
      graine: 20261202, nbLivraisons: 0
    };
  }

  // Générateur pseudo-aléatoire déterministe (même démo à chaque fois)
  function alea() {
    S.graine = (S.graine + 0x6D2B79F5) | 0;
    var t = S.graine;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function heure() {
    var d = new Date();
    return d.toLocaleTimeString("fr-FR") + "." + String(d.getMilliseconds()).padStart(3, "0");
  }
  function clientParNom(nom) {
    for (var k in S.clients) if (S.clients[k].cfg.nom === nom) return S.clients[k];
    return null;
  }

  /* ---------- Mise en correspondance des champs ---------- */
  function valeur(r, chemin) {
    if (chemin === "telephone") return r.telNorm;
    var v = r.lead;
    chemin.split(".").forEach(function (p) { v = v == null ? undefined : v[p]; });
    return v;
  }
  function construirePayload(r, cs) {
    var corps = {};
    Object.keys(cs.mapping).forEach(function (nous) { corps[cs.mapping[nous]] = valeur(r, nous); });
    corps.source = "edilead";
    corps.lead_id = r.lead.id;
    corps.score_qualite = r.score;
    return corps;
  }
  function entetes(cs) {
    var a = cs.cfg.auth;
    var h = { "Content-Type": "application/json" };
    if (/Bearer|OAuth/.test(a)) h.Authorization = "Bearer eyJhbGciOi…" + (cs.tokenRenouvele ? "9Kq2" : "x7Fd") + " (masqué)";
    else if (/X-Api-Key/.test(a)) h["X-Api-Key"] = "••••••••3f2a";
    return h;
  }

  /* ---------- Réponses simulées des serveurs clients ---------- */
  function simulerReponse(cs, tentative, rejeu) {
    var id = cs.cfg.id;
    var ms = Math.round(80 + alea() * 320);
    if (id === "assur_c" && cs.livres >= 24 && !cs.tokenRenouvele) {
      return { code: 401, ms: ms, corps: { error: "invalid_token", message: "Le token d'accès a expiré. Renouvelez-le via /oauth/token." } };
    }
    if (id === "immo_a" && cs.livres >= 42 && !cs.mappingCorrige) {
      return { code: 400, ms: ms, corps: { error: "validation_error", detail: "Champ requis manquant : postal_code", champs_inconnus: ["zip"] } };
    }
    if (id === "credit_b") {
      // Panne franche pendant 3 leads ; tant qu'elle n'est pas terminée, le rejeu échoue aussi
      var dansPanne = !cs.panneTerminee && (rejeu ? cs.panneVue : (cs.reserve >= 18 && cs.reserve <= 20));
      if (dansPanne) cs.panneVue = true;
      if (dansPanne) return { code: 500, ms: ms + 2000, corps: { error: "internal_server_error", message: "Upstream database unavailable" } };
      if (!rejeu && tentative === 1 && alea() < 0.12) return { code: 500, ms: ms + 900, corps: { error: "internal_server_error", message: "Timeout" } };
    }
    var code = id === "pro_e" ? 201 : 200;
    return { code: code, ms: ms, corps: { status: code === 201 ? "created" : "accepted", id_client: (id.split("_")[0] + "-" + Math.floor(100000 + alea() * 899999)) } };
  }

  /* ---------- Journal ---------- */
  function journal(cls, texte, detail) {
    S.logs.push({ cls: cls, texte: texte, detail: detail || null });
    var j = $("journal");
    if (S.logs.length === 1) j.innerHTML = "";
    var div = document.createElement("div");
    div.className = cls;
    div.setAttribute("data-i", S.logs.length - 1);
    div.innerHTML = '<span class="h">' + heure() + "</span>  " + U().esc(texte);
    j.appendChild(div);
    if (j.children.length > 600) j.removeChild(j.firstChild);
    j.scrollTop = j.scrollHeight;
    if (detail) afficherPayload(detail);
  }

  function colorerJson(obj) {
    var s = U().esc(JSON.stringify(obj, null, 2));
    return s.replace(/(&quot;[^&]*?&quot;)(\s*:)?/g, function (m, chaine, deuxPoints) {
      return deuxPoints ? '<span class="cle">' + chaine + "</span>" + deuxPoints : '<span class="chaine">' + chaine + "</span>";
    });
  }

  function afficherPayload(d) {
    var html = '<span class="titre">// Requête</span>\n' +
      U().esc(d.methode + " " + d.url) + "\n" +
      Object.keys(d.entetes).map(function (k) { return U().esc(k + ": " + d.entetes[k]); }).join("\n") + "\n\n" +
      colorerJson(d.corps) + "\n\n" +
      '<span class="titre">// Réponse (' + d.reponse.ms + " ms)</span>\n" +
      "HTTP " + d.reponse.code + " " + libelleCode(d.reponse.code) + "\n" + colorerJson(d.reponse.corps);
    $("payload").innerHTML = html;
    $("payload-lead").textContent = d.lead + " → " + d.client + (d.tentative > 1 ? " · tentative " + d.tentative : "");
  }

  function libelleCode(c) {
    return { 200: "OK", 201: "Created", 250: "OK", 400: "Bad Request", 401: "Unauthorized", 500: "Internal Server Error" }[c] || "";
  }

  /* ---------- Envoi d'un lead ---------- */
  async function envoyer(r, cs, rejeu) {
    for (var tentative = 1; tentative <= 1 + ATTENTES_S.length; tentative++) {
      var corps = construirePayload(r, cs);
      var rep = simulerReponse(cs, tentative, rejeu);
      cs.envois++;
      var detail = { methode: "POST", url: cs.cfg.endpoint, entetes: entetes(cs), corps: corps, reponse: rep, lead: r.lead.id, client: cs.cfg.nom, tentative: tentative };
      var prefixe = r.lead.id + " → " + cs.cfg.nom + "  POST " + cs.cfg.endpoint.replace(/^https:\/\//, "");
      if (rep.code < 300) {
        cs.livres++;
        S.c.livres++;
        S.dernierOk = detail;
        journal("s200", prefixe + "  " + rep.code + " " + libelleCode(rep.code) + " (" + rep.ms + " ms)" + (tentative > 1 ? " · réussi à la tentative " + tentative : ""), detail);
        return true;
      }
      if (rep.code === 400 || rep.code === 401) {
        S.c["c" + rep.code]++;
        cs.erreurs++;
        journal("s" + rep.code, prefixe + "  " + rep.code + " " + libelleCode(rep.code) + " : " + (rep.corps.detail || rep.corps.message) + " → file d'attente", detail);
        S.file.push({ r: r, cs: cs, code: rep.code });
        return false;
      }
      // 500 : nouvelle tentative espacée
      S.c.c500++;
      cs.erreurs++;
      if (tentative <= ATTENTES_S.length) {
        var attente = ATTENTES_S[tentative - 1];
        journal("s500", prefixe + "  500 " + libelleCode(500) + " → nouvelle tentative " + tentative + "/3 dans " + attente + " s", detail);
        await dormir(attente * 1000 * ECHELLE_TEMPS * LG.vitesse);
      } else {
        journal("s500", prefixe + "  500 : échec après 3 nouvelles tentatives → file d'attente + alerte", detail);
        S.file.push({ r: r, cs: cs, code: 500 });
        return false;
      }
    }
  }

  async function envoyerCsv(cs) {
    if (!cs.csv.length) return;
    var colonnes = Object.keys(cs.mapping).map(function (k) { return cs.mapping[k]; });
    var nomFichier = "leads_" + cs.cfg.id + "_" + LG.jeu.meta.date_reference.slice(0, 10) + ".csv";
    var apercu = cs.csv.slice(0, 3).map(function (r) {
      var p = construirePayload(r, cs);
      return colonnes.map(function (c) { return p[c]; }).join(";");
    });
    var detail = {
      methode: "SMTP", url: cs.cfg.endpoint,
      entetes: { "Objet": "Leads du jour : " + cs.csv.length + " contacts", "Pièce jointe": nomFichier },
      corps: { fichier: nomFichier, lignes: cs.csv.length, colonnes: colonnes, apercu: apercu },
      reponse: { code: 250, ms: 210, corps: { smtp: "250 2.0.0 Message accepté" } },
      lead: cs.csv.length + " leads", client: cs.cfg.nom, tentative: 1
    };
    cs.livres += cs.csv.length;
    S.c.livres += cs.csv.length;
    journal("s200", "Lot CSV → " + cs.cfg.nom + "  email à " + cs.cfg.endpoint + " : " + nomFichier + " (" + cs.csv.length + " lignes)  250 OK", detail);
  }

  /* ---------- Livraison complète ---------- */
  async function livrer() {
    if (S.enCours) return;
    if (S.termine || S.logs.length) reset();
    S.enCours = true;
    majBoutons();
    var aLivrer = LG.resultats.filter(function (r) { return r.statut === "OK"; })
      .sort(function (a, b) { return String(a.lead.date_creation).localeCompare(String(b.lead.date_creation)); });
    $("livraison-etat").textContent = "Livraison en cours : " + aLivrer.length + " leads OK.";
    journal("info", "Début de livraison : " + aLivrer.length + " leads OK (seuil " + LG.seuil + "), " + Object.keys(S.clients).length + " clients.");
    for (var i = 0; i < aLivrer.length; i++) {
      var r = aLivrer[i];
      var cs = clientParNom(r.lead.client_cible);
      if (!cs) { journal("s400", r.lead.id + " : client « " + r.lead.client_cible + " » inconnu, lead non routé."); continue; }
      if (cs.reserve >= cs.cfg.plafond_quotidien) {
        S.c.reportes++;
        if (S.c.reportes === 1 || cs.reserve === cs.cfg.plafond_quotidien) {
          journal("info", cs.cfg.nom + " : plafond quotidien atteint (" + cs.cfg.plafond_quotidien + ") → leads suivants reportés à demain.");
          cs.reserve++;
        }
        continue;
      }
      cs.reserve++;
      if (cs.cfg.format === "CSV par email") { cs.csv.push(r); majCompteurs(); continue; }
      await envoyer(r, cs, false);
      majCompteurs();
      await dormir(22 * LG.vitesse);
    }
    for (var k in S.clients) if (S.clients[k].cfg.format === "CSV par email") await envoyerCsv(S.clients[k]);
    S.enCours = false;
    S.termine = true;
    S.nbLivraisons++;
    if (S.dernierOk) afficherPayload(S.dernierOk); // on termine sur un vrai payload JSON livré
    var fin = "Terminé : " + S.c.livres + " livrés, " + S.file.length + " en file d'attente, " + S.c.reportes + " reportés (plafond).";
    journal("info", fin);
    $("livraison-etat").textContent = fin;
    majTout();
    LG.surChangement("livraison");
  }

  /* ---------- Réparations ---------- */
  var ACTIONS = {
    assur_c: {
      code: 401,
      diagnostic: "Assureur C : token OAuth2 expiré. Les envois sont refusés depuis le 25ᵉ lead.",
      bouton: "Renouveler le token",
      faire: function (cs) { cs.tokenRenouvele = true; journal("info", "POST partenaires.assureur-c.example/oauth/token → 200 : nouveau token, valide 24 h. À automatiser (renouvellement avant expiration)."); }
    },
    immo_a: {
      code: 400,
      diagnostic: "Client Immo A : « Champ requis manquant : postal_code ». Le client a renommé « zip » en « postal_code » sans prévenir.",
      bouton: "Corriger la correspondance",
      faire: function (cs) { cs.mappingCorrige = true; cs.mapping.code_postal = "postal_code"; journal("info", "Correspondance Client Immo A mise à jour : code_postal → postal_code (au lieu de zip)."); }
    },
    credit_b: {
      code: 500,
      diagnostic: "Courtier Crédit B : serveur en panne (500), 3 nouvelles tentatives échouées. Ce n'est pas un problème de notre côté.",
      bouton: "Vérifier le service",
      faire: function (cs) { cs.panneTerminee = true; journal("info", "GET hooks.courtier-credit-b.example/health → 200 : service rétabli."); }
    }
  };

  function reparer(id) {
    var cs = S.clients[id];
    if (!cs || !ACTIONS[id]) return;
    ACTIONS[id].faire(cs);
    cs.repare = true;
    majTout();
  }

  async function rejouer() {
    if (S.enCours || !S.file.length) return;
    S.enCours = true;
    majBoutons();
    var file = S.file;
    S.file = [];
    journal("info", "Rejeu de la file d'attente : " + file.length + " leads.");
    for (var i = 0; i < file.length; i++) {
      await envoyer(file[i].r, file[i].cs, true);
      majCompteurs();
      await dormir(40 * LG.vitesse);
    }
    S.enCours = false;
    var fin = "Rejeu terminé : " + (file.length - S.file.length) + " livrés, " + S.file.length + " toujours en file.";
    journal("info", fin);
    $("livraison-etat").textContent = fin;
    majTout();
    LG.surChangement("livraison");
  }

  async function reparerEtRejouer() {
    for (var id in ACTIONS) {
      if (S.file.some(function (f) { return f.cs.cfg.id === id; })) {
        reparer(id);
        await dormir(500 * LG.vitesse);
      }
    }
    await rejouer();
  }

  /* ---------- Rendu ---------- */
  function majCompteurs() {
    var c = S.c;
    function cl(cls, n, lib) { return '<div class="cl ' + cls + '"><b>' + n + "</b><span>" + lib + "</span></div>"; }
    $("compteurs-livraison").innerHTML =
      cl("c200", c.livres, "Livrés (2xx)") + cl("c400", c.c400, "400 format refusé") + cl("c401", c.c401, "401 token expiré") +
      cl("c500", c.c500, "500 panne client") + cl("", S.file.length, "En file d'attente") + cl("", c.reportes, "Reportés (plafond)");
  }

  function renderClients() {
    $("clients").innerHTML = Object.keys(S.clients).map(function (k) {
      var cs = S.clients[k], c = cs.cfg;
      var enFile = S.file.filter(function (f) { return f.cs === cs; }).length;
      var etat = enFile ? "ko" : cs.erreurs && !cs.repare ? "attention" : "";
      var etatTxt = enFile ? enFile + " en file d'attente" : cs.livres ? cs.livres + " livrés" : "Opérationnel";
      var mapping = Object.keys(cs.mapping).map(function (nous) {
        var renomme = cs.mapping[nous] !== c.mapping[nous];
        return "<tr" + (renomme ? ' class="renomme"' : "") + "><td><code>" + U().esc(nous) + "</code></td><td>→</td><td><code>" + U().esc(cs.mapping[nous]) + "</code>" + (renomme ? " (corrigé)" : "") + "</td></tr>";
      }).join("");
      var remplissage = Math.min(100, Math.round(Math.min(cs.reserve, c.plafond_quotidien) / c.plafond_quotidien * 100));
      var zone = c.departements.length > 25 ? "France entière" : c.departements.length + " départements";
      return '<div class="client"><div class="client-tete"><span class="etat ' + etat + '"></span><span class="client-nom">' + U().esc(c.nom) + '</span><span class="badge badge-neutre" style="margin-left:auto">' + U().esc(c.format) + "</span></div>" +
        '<div class="client-ligne">Thématiques : <b>' + U().esc(c.thematiques.join(", ")) + "</b></div>" +
        '<div class="client-ligne">Zone : <b>' + zone + "</b> · Auth : <b>" + U().esc(c.auth) + "</b></div>" +
        '<div class="client-ligne">Plafond du jour : <b>' + Math.min(cs.reserve, c.plafond_quotidien) + " / " + c.plafond_quotidien + "</b> · " + etatTxt + "</div>" +
        '<div class="jauge"><i style="width:' + remplissage + '%"></i></div>' +
        '<details class="mapping"><summary>Correspondance des champs</summary><table>' + mapping + "</table></details></div>";
    }).join("");
  }

  function renderReparations() {
    var html = [];
    Object.keys(ACTIONS).forEach(function (id) {
      var cs = S.clients[id];
      if (!cs) return;
      var n = S.file.filter(function (f) { return f.cs === cs; }).length;
      if (!n && !cs.repare) return;
      var a = ACTIONS[id];
      html.push('<div class="reparation' + (cs.repare ? " fait" : "") + '"><span class="code c' + a.code + '">' + a.code + '</span><span class="txt">' + U().esc(a.diagnostic) +
        (n ? " <b>" + n + " lead" + (n > 1 ? "s" : "") + " en file.</b>" : "") + "</span>" +
        (cs.repare ? '<span class="badge badge-ok">Corrigé</span>' : '<button class="btn btn-petit" type="button" data-reparer="' + id + '">' + a.bouton + "</button>") + "</div>");
    });
    $("reparations").innerHTML = html.length ? html.join("") : (S.termine ? '<p class="vide-msg">Aucune erreur en attente.</p>' : $("reparations").innerHTML);
  }

  function majBoutons() {
    $("btn-livrer").disabled = S.enCours;
    $("btn-reset-livraison").disabled = S.enCours;
    $("btn-rejouer").disabled = S.enCours || !S.file.length;
    $("btn-rejouer").textContent = "Rejouer la file d'attente" + (S.file.length ? " (" + S.file.length + ")" : "");
    var nonRepares = Object.keys(ACTIONS).filter(function (id) { return S.clients[id] && !S.clients[id].repare && S.file.some(function (f) { return f.cs.cfg.id === id; }); });
    $("file-etat").textContent = S.file.length ? (nonRepares.length ? "Corrigez d'abord la cause, sinon les leads repartiront en erreur." : "Causes corrigées : la file peut être rejouée.") : "";
  }

  function majTout() { majCompteurs(); renderClients(); renderReparations(); majBoutons(); }

  function reset() {
    S = etatInitial();
    $("journal").innerHTML = '<div class="vide">En attente de livraison. Cliquez sur « Livrer les leads OK ».</div>';
    $("payload").innerHTML = '<span class="titre">Le payload JSON envoyé au client s\'affichera ici, après mise en correspondance des champs.</span>';
    $("payload-lead").textContent = "";
    $("reparations").innerHTML = '<p class="vide-msg">Aucune erreur pour l\'instant. Lancez une livraison : trois pannes typiques vont apparaître (token expiré, champ renommé chez le client, serveur en panne).</p>';
    var nbOk = LG.resultats ? LG.resultats.filter(function (r) { return r.statut === "OK"; }).length : 0;
    $("livraison-etat").textContent = "Prêt : " + nbOk + " leads OK à livrer.";
    $("btn-livrer").textContent = "Livrer les " + nbOk + " leads OK";
    majTout();
  }

  /* Résumé pour le reporting : livrés par client si la livraison a tourné. */
  function resume() {
    if (!S || !S.termine) return null;
    var parClient = {};
    for (var k in S.clients) parClient[S.clients[k].cfg.nom] = S.clients[k].livres;
    return { livres: S.c.livres, file: S.file.length, reportes: S.c.reportes, erreurs: S.c.c400 + S.c.c401 + S.c.c500, parClient: parClient,
      clientsEnErreur: Object.keys(S.clients).filter(function (k) { return S.file.some(function (f) { return f.cs === S.clients[k]; }); }).map(function (k) { return S.clients[k].cfg.nom; }) };
  }

  function init() {
    S = etatInitial();
    $("btn-livrer").addEventListener("click", function () { livrer(); });
    $("btn-reset-livraison").addEventListener("click", function () { reset(); LG.surChangement("livraison"); });
    $("btn-rejouer").addEventListener("click", function () { rejouer(); });
    $("reparations").addEventListener("click", function (e) {
      var b = e.target.closest("[data-reparer]");
      if (b) reparer(b.getAttribute("data-reparer"));
    });
    $("journal").addEventListener("click", function (e) {
      var d = e.target.closest("[data-i]");
      if (!d) return;
      var log = S.logs[Number(d.getAttribute("data-i"))];
      if (log && log.detail) afficherPayload(log.detail);
    });
  }

  window.Livraison = {
    init: init, reset: reset, livrer: livrer, rejouer: rejouer, reparerEtRejouer: reparerEtRejouer, resume: resume,
    enCours: function () { return S && S.enCours; }
  };
})();
