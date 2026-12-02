/* Écran 1 : contrôle qualité avant livraison */
(function () {
  "use strict";
  var R = window.LeadGuardRegles;
  var PAGE = 40;

  var etat = {
    filtre: { statut: "", theme: "", raison: "", texte: "" },
    limite: PAGE
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function nf(n, d) { return Number(n).toLocaleString("fr-FR", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }); }
  function euros(n) { return nf(Math.round(n)) + " €"; }
  function badge(statut) {
    var cls = statut === "OK" ? "badge-ok" : statut === "Rejeté" ? "badge-rejet" : "badge-verif";
    return '<span class="badge ' + cls + '">' + esc(statut) + "</span>";
  }
  function couleurScore(s) { return s >= 80 ? "var(--ok)" : s >= 60 ? "var(--verif)" : "var(--rejet)"; }
  function scoreHtml(s) {
    return '<span class="score"><span class="score-barre"><i style="width:' + s + "%;background:" + couleurScore(s) + '"></i></span><b>' + s + "</b></span>";
  }
  function dateCourte(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }

  function raisonsAffichees(r) {
    var liste = r.raisons.slice();
    if (r.sousSeuil) liste.push({ code: "seuil", niveau: "verifier", texte: "Score " + r.score + " sous le seuil" });
    return liste;
  }

  function codesRaisons(r) {
    return raisonsAffichees(r).map(function (x) { return x.code; });
  }

  /* ---------- Indicateurs ---------- */
  function stats(res) {
    var s = { total: res.length, ok: 0, verif: 0, rejet: 0, litigeEvite: 0 };
    var prix = LG.jeu.meta.prix_vente || {};
    res.forEach(function (r) {
      if (r.statut === "OK") s.ok++;
      else if (r.statut === "Rejeté") { s.rejet++; s.litigeEvite += prix[r.lead.thematique] || 30; }
      else s.verif++;
    });
    s.tauxRejet = s.total ? s.rejet / s.total : 0;
    return s;
  }

  function kpi(lib, val, sous, cls) {
    return '<div class="kpi ' + (cls || "") + '"><div class="kpi-lib">' + lib + '</div><div class="kpi-val">' + val + '</div><div class="kpi-sous">' + (sous || "&nbsp;") + "</div></div>";
  }

  function renderKpis(animer) {
    var s = stats(LG.resultats);
    var html =
      kpi("Leads reçus", nf(s.total), LG.sourceLibelle) +
      kpi("OK à livrer", nf(s.ok), nf(s.total ? s.ok / s.total * 100 : 0, 1) + " %", "ok") +
      kpi("À vérifier", nf(s.verif), "requalification", "verif") +
      kpi("Rejetés", nf(s.rejet), "non livrés", "rejet") +
      kpi("Taux de rejet", nf(s.tauxRejet * 100, 1) + " %", "avant livraison") +
      kpi("Litiges évités", euros(s.litigeEvite), "rejetés × prix de vente fictif", "accent");
    $("kpis-controle").innerHTML = html;
    if (animer) {
      $("kpis-controle").querySelectorAll(".kpi-val").forEach(function (el) { compter(el); });
    }
  }

  function compter(el) {
    var final = el.textContent;
    var m = final.match(/^([\d\s  ]+)(,\d+)?(.*)$/);
    if (!m) return;
    var cible = parseFloat((m[1] + (m[2] || "")).replace(/[\s  ]/g, "").replace(",", "."));
    var dec = m[2] ? m[2].length - 1 : 0;
    var t0 = performance.now(), duree = 900;
    function pas(t) {
      var p = Math.min(1, (t - t0) / duree);
      var v = cible * (1 - Math.pow(1 - p, 3));
      el.textContent = nf(v, dec) + m[3];
      if (p < 1) requestAnimationFrame(pas); else el.textContent = final;
    }
    requestAnimationFrame(pas);
  }

  /* ---------- Seuil ---------- */
  function renderSeuilEffet() {
    var res = LG.resultats;
    var sousSeuil = res.filter(function (r) { return r.sousSeuil; }).length;
    var ok = res.filter(function (r) { return r.statut === "OK"; });
    var scoreMoyen = ok.length ? ok.reduce(function (a, r) { return a + r.score; }, 0) / ok.length : 0;
    $("seuil-effet").innerHTML = "Au seuil de <strong>" + LG.seuil + "</strong> : <strong>" + sousSeuil + "</strong> lead" + (sousSeuil > 1 ? "s" : "") +
      " valide" + (sousSeuil > 1 ? "s" : "") + " mais faible" + (sousSeuil > 1 ? "s" : "") + " passe" + (sousSeuil > 1 ? "nt" : "") + " en vérification ; score moyen des leads livrés : <strong>" + nf(scoreMoyen, 1) + "</strong>.";
  }

  /* ---------- Règles ---------- */
  function renderRegles() {
    var comptes = {};
    LG.resultats.forEach(function (r) {
      var vus = {};
      r.raisons.forEach(function (x) {
        var code = x.code === "fraicheur_24" ? null : x.code === "telephone_fixe" ? null : x.code === "rapide" ? null : x.code === "ip" ? null : x.code;
        if (code && !vus[code]) { comptes[code] = (comptes[code] || 0) + 1; vus[code] = 1; }
      });
    });
    $("regles").innerHTML = R.REGLES.map(function (g, i) {
      var actif = etat.filtre.raison === g.code ? " active" : "";
      var niv = g.niveau === "bloquant" ? '<span class="badge badge-rejet">Bloquant</span>' : '<span class="badge badge-verif">À vérifier</span>';
      return '<button type="button" class="regle' + actif + '" data-code="' + g.code + '">' +
        '<div class="regle-tete"><span class="regle-num">' + (i + 1) + '</span><span class="regle-nom">' + esc(g.nom) + "</span></div>" +
        '<div class="regle-desc">' + esc(g.desc) + "</div>" +
        '<div class="regle-pied">' + niv + '<span class="compte">' + (comptes[g.code] || 0) + " lead" + ((comptes[g.code] || 0) > 1 ? "s" : "") + "</span></div></button>";
    }).join("");
  }

  /* ---------- Filtres ---------- */
  function remplirFiltres() {
    var themes = {}, raisons = {};
    LG.resultats.forEach(function (r) {
      themes[r.lead.thematique] = 1;
      codesRaisons(r).forEach(function (c) { raisons[c] = 1; });
    });
    var selT = $("f-theme"), selR = $("f-raison");
    var vT = selT.value, vR = selR.value;
    selT.innerHTML = '<option value="">Toutes les thématiques</option>' + Object.keys(themes).sort().map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + "</option>"; }).join("");
    var ordre = ["consentement", "email", "telephone", "doublon", "robot", "fraicheur", "coherence", "seuil", "rapide", "ip", "telephone_fixe", "fraicheur_24"];
    selR.innerHTML = '<option value="">Toutes les raisons</option>' + ordre.filter(function (c) { return raisons[c] || c === "seuil"; }).map(function (c) { return '<option value="' + c + '">' + esc(R.libelleRaison(c)) + "</option>"; }).join("");
    selT.value = vT; selR.value = vR;
  }

  function filtrer() {
    var f = etat.filtre;
    var q = f.texte.trim().toLowerCase();
    return LG.resultats.filter(function (r) {
      if (f.statut && r.statut !== f.statut) return false;
      if (f.theme && r.lead.thematique !== f.theme) return false;
      if (f.raison && codesRaisons(r).indexOf(f.raison) < 0) return false;
      if (q) {
        var l = r.lead;
        var hay = [l.id, l.prenom, l.nom, l.email, l.telephone, l.client_cible, l.site_source].join(" ").toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  /* ---------- Tableau ---------- */
  function renderTable() {
    var liste = filtrer();
    // Plus récents en premier
    liste.sort(function (a, b) { return String(b.lead.date_creation).localeCompare(String(a.lead.date_creation)); });
    var vis = liste.slice(0, etat.limite);
    $("f-compteur").textContent = liste.length + " lead" + (liste.length > 1 ? "s" : "") + " affiché" + (liste.length > 1 ? "s" : "");

    var lignes = vis.map(function (r) {
      var l = r.lead;
      var rs = raisonsAffichees(r);
      var raisonsHtml = rs.length ? rs.map(function (x) {
        var cls = x.niveau === "bloquant" ? "raison-bloq" : x.niveau === "verifier" ? "raison-verif" : "raison-pen";
        return '<span class="' + cls + '">' + esc(x.texte) + "</span>";
      }).join("") : '<span class="muted">Aucune</span>';
      return '<tr data-id="' + esc(l.id) + '">' +
        '<td class="mono nowrap">' + esc(l.id) + "</td>" +
        '<td class="nowrap">' + dateCourte(l.date_creation) + "</td>" +
        "<td><div>" + esc(l.thematique) + '</div><div class="contact-sous">' + esc(l.client_cible) + "</div></td>" +
        '<td><div class="contact-nom">' + esc(l.prenom + " " + l.nom) + '</div><div class="contact-sous">' + esc(l.email) + " · " + esc(r.telNorm || l.telephone) + "</div></td>" +
        '<td class="num">' + scoreHtml(r.score) + "</td>" +
        "<td>" + badge(r.statut) + "</td>" +
        '<td><div class="raisons">' + raisonsHtml + "</div></td></tr>";
    }).join("");
    $("tbody-leads").innerHTML = lignes || '<tr><td colspan="7" class="muted">Aucun lead ne correspond aux filtres.</td></tr>';

    $("cartes-leads").innerHTML = vis.map(function (r) {
      var l = r.lead;
      var rs = raisonsAffichees(r);
      return '<div class="lead-carte" data-id="' + esc(l.id) + '">' +
        '<div class="lead-carte-tete">' + badge(r.statut) + '<span class="mono muted">' + esc(l.id) + "</span>" + scoreHtml(r.score) + "</div>" +
        '<div style="margin-top:6px"><span class="contact-nom">' + esc(l.prenom + " " + l.nom) + "</span> · " + esc(l.thematique) + "</div>" +
        '<div class="contact-sous">' + esc(l.client_cible) + " · " + dateCourte(l.date_creation) + "</div>" +
        (rs.length ? '<div class="raisons" style="margin-top:6px">' + rs.map(function (x) {
          var cls = x.niveau === "bloquant" ? "raison-bloq" : x.niveau === "verifier" ? "raison-verif" : "raison-pen";
          return '<span class="' + cls + '">' + esc(x.texte) + "</span>";
        }).join("") + "</div>" : "") + "</div>";
    }).join("") || '<p class="muted">Aucun lead ne correspond aux filtres.</p>';

    $("btn-plus").style.display = liste.length > etat.limite ? "" : "none";
  }

  /* ---------- Détail d'un lead ---------- */
  function ouvrirDetail(id) {
    var r = LG.resultats.filter(function (x) { return x.lead.id === id; })[0];
    if (!r) return;
    var l = r.lead;
    $("tiroir-titre").textContent = l.id;
    $("tiroir-badge").innerHTML = badge(r.statut) + " " + scoreHtml(r.score);
    var noms = { email: "Email", telephone: "Téléphone", doublon: "Doublon", consentement: "Consentement", fraicheur: "Fraîcheur", robot: "Robot", coherence: "Cohérence" };
    var verifs = R.REGLES.map(function (g) {
      var c = r.controles[g.code];
      var ico = !c.ok ? (c.verifier ? '<span class="ico ico-verif">!</span>' : '<span class="ico ico-rejet">✕</span>') : (c.avertissement ? '<span class="ico ico-pen">~</span>' : '<span class="ico ico-ok">✓</span>');
      return "<li>" + ico + "<div><b>" + esc(g.nom) + "</b><br><span class='muted'>" + esc(c.texte) + "</span></div></li>";
    }).join("");
    var c = l.consentement;
    var consent = c ? '<dl class="def">' +
      "<dt>Horodatage</dt><dd>" + esc(c.horodatage || "manquant") + "</dd>" +
      "<dt>URL formulaire</dt><dd>" + esc(c.url_formulaire || "manquante") + "</dd>" +
      "<dt>Texte affiché</dt><dd>" + esc(c.texte_affiche || "manquant") + "</dd>" +
      "<dt>IP</dt><dd>" + esc(c.ip || "non capturée") + "</dd>" +
      "<dt>Case cochée</dt><dd>" + (c.case_cochee ? "oui" : "<b style='color:var(--rejet)'>non</b>") + "</dd></dl>"
      : "<p style='color:var(--rejet);font-weight:700'>Aucune preuve de consentement transmise par le site source.</p>";
    var calc = "100" + r.raisons.map(function (x) { return " − " + x.points; }).join("") + " = " + r.score;
    $("tiroir-corps").innerHTML =
      '<div class="sous-titre" style="margin-top:0">Lead</div><dl class="def">' +
      "<dt>Reçu le</dt><dd>" + new Date(l.date_creation).toLocaleString("fr-FR") + "</dd>" +
      "<dt>Thématique</dt><dd>" + esc(l.thematique) + "</dd>" +
      "<dt>Client cible</dt><dd>" + esc(l.client_cible) + "</dd>" +
      "<dt>Site source</dt><dd>" + esc(l.site_source) + "</dd>" +
      "<dt>Contact</dt><dd>" + esc(l.prenom + " " + l.nom) + "</dd>" +
      "<dt>Email</dt><dd>" + esc(l.email) + "</dd>" +
      "<dt>Téléphone</dt><dd>" + esc(l.telephone) + (r.telNorm ? " → <code>" + r.telNorm + "</code>" : "") + "</dd>" +
      "<dt>Code postal</dt><dd>" + esc(l.code_postal) + "</dd>" +
      "<dt>Remplissage</dt><dd>" + esc(l.temps_remplissage_sec) + " s</dd>" +
      "<dt>Coût d'acquisition</dt><dd>" + nf(l.cout_acquisition, 2) + " €</dd></dl>" +
      '<div class="sous-titre">Les 7 contrôles</div><ul class="verif-liste">' + verifs + "</ul>" +
      '<div class="sous-titre">Calcul du score</div><p class="mono">' + calc + "</p>" +
      (r.sousSeuil ? "<p class='muted' style='margin-top:4px'>Sous le seuil de " + LG.seuil + " : mis en vérification.</p>" : "") +
      '<div class="sous-titre">Preuve de consentement</div>' + consent;
    $("tiroir").classList.add("ouvert");
    $("tiroir").setAttribute("aria-hidden", "false");
    $("voile").classList.add("ouvert");
  }

  function fermerDetail() {
    $("tiroir").classList.remove("ouvert");
    $("tiroir").setAttribute("aria-hidden", "true");
    $("voile").classList.remove("ouvert");
  }

  /* ---------- Import CSV ---------- */
  function parseCsv(texte) {
    texte = texte.replace(/^﻿/, "");
    var premiere = texte.split(/\r?\n/)[0];
    var sep = (premiere.match(/;/g) || []).length >= (premiere.match(/,/g) || []).length ? ";" : ",";
    var lignes = [], champ = "", ligne = [], guill = false;
    for (var i = 0; i < texte.length; i++) {
      var ch = texte[i];
      if (guill) {
        if (ch === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
        else if (ch === '"') guill = false;
        else champ += ch;
      } else if (ch === '"') guill = true;
      else if (ch === sep) { ligne.push(champ); champ = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && texte[i + 1] === "\n") i++;
        ligne.push(champ); champ = "";
        if (ligne.some(function (x) { return x !== ""; })) lignes.push(ligne);
        ligne = [];
      } else champ += ch;
    }
    if (champ !== "" || ligne.length) { ligne.push(champ); if (ligne.some(function (x) { return x !== ""; })) lignes.push(ligne); }
    var tete = lignes.shift().map(function (h) { return h.trim(); });
    return lignes.map(function (cols) {
      var o = {};
      tete.forEach(function (h, k) { o[h] = (cols[k] || "").trim(); });
      return o;
    });
  }

  function versLead(o, i) {
    var aConsent = o.consentement_horodatage || o.consentement_url_formulaire || o.consentement_texte_affiche || o.consentement_case_cochee;
    var coche = String(o.consentement_case_cochee || "").toLowerCase();
    return {
      id: o.id || "IMP-" + String(i + 1).padStart(5, "0"),
      date_creation: o.date_creation || new Date().toISOString(),
      thematique: o.thematique || "Non renseignée",
      site_source: o.site_source || "",
      prenom: o.prenom || "", nom: o.nom || "", email: o.email || "", telephone: o.telephone || "",
      code_postal: o.code_postal || "",
      consentement: aConsent ? {
        horodatage: o.consentement_horodatage || "",
        url_formulaire: o.consentement_url_formulaire || "",
        texte_affiche: o.consentement_texte_affiche || "",
        ip: o.consentement_ip || "",
        case_cochee: ["oui", "true", "1", "vrai", "yes"].indexOf(coche) >= 0
      } : null,
      temps_remplissage_sec: o.temps_remplissage_sec === "" || o.temps_remplissage_sec == null ? NaN : Number(o.temps_remplissage_sec),
      client_cible: o.client_cible || "",
      cout_acquisition: parseFloat(String(o.cout_acquisition || "0").replace(",", ".")) || 0
    };
  }

  function importer(fichier) {
    var lecteur = new FileReader();
    lecteur.onload = function () {
      try {
        var lignes = parseCsv(String(lecteur.result));
        if (!lignes.length) throw new Error("Fichier vide");
        if (!("email" in lignes[0]) || !("telephone" in lignes[0])) throw new Error("Colonnes « email » et « telephone » attendues (voir le modèle CSV)");
        var leads = lignes.map(versLead);
        LG.chargerLeads(leads, "Import : " + fichier.name + " (" + leads.length + " leads)", true);
        LG.toast("Import réussi : " + leads.length + " leads contrôlés.");
      } catch (e) {
        LG.toast("Import impossible : " + e.message);
      }
    };
    lecteur.readAsText(fichier, "utf-8");
  }

  /* ---------- Rendu global ---------- */
  function render(animer) {
    R.appliquerSeuil(LG.resultats, LG.seuil);
    renderKpis(animer);
    renderSeuilEffet();
    renderRegles();
    remplirFiltres();
    renderTable();
    $("source-donnees").textContent = LG.sourceLibelle;
  }

  function init() {
    $("seuil").addEventListener("input", function (e) {
      LG.seuil = Number(e.target.value);
      $("seuil-val").textContent = LG.seuil;
      R.appliquerSeuil(LG.resultats, LG.seuil);
      renderKpis(false);
      renderSeuilEffet();
      renderTable();
      LG.surChangement();
    });
    ["f-statut", "f-theme", "f-raison"].forEach(function (id) {
      $(id).addEventListener("change", function (e) {
        var cle = { "f-statut": "statut", "f-theme": "theme", "f-raison": "raison" }[id];
        etat.filtre[cle] = e.target.value;
        etat.limite = PAGE;
        if (cle === "raison") renderRegles();
        renderTable();
      });
    });
    $("f-texte").addEventListener("input", function (e) { etat.filtre.texte = e.target.value; etat.limite = PAGE; renderTable(); });
    $("btn-plus").addEventListener("click", function () { etat.limite += PAGE; renderTable(); });
    $("regles").addEventListener("click", function (e) {
      var b = e.target.closest(".regle");
      if (!b) return;
      var code = b.getAttribute("data-code");
      etat.filtre.raison = etat.filtre.raison === code ? "" : code;
      $("f-raison").value = etat.filtre.raison;
      etat.limite = PAGE;
      renderRegles();
      renderTable();
    });
    function clicLigne(e) {
      var el = e.target.closest("[data-id]");
      if (el) ouvrirDetail(el.getAttribute("data-id"));
    }
    $("tbody-leads").addEventListener("click", clicLigne);
    $("cartes-leads").addEventListener("click", clicLigne);
    $("voile").addEventListener("click", fermerDetail);
    $("tiroir-fermer").addEventListener("click", fermerDetail);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") fermerDetail(); });
    $("import-csv").addEventListener("change", function (e) {
      if (e.target.files && e.target.files[0]) importer(e.target.files[0]);
      e.target.value = "";
    });
  }

  window.Controle = {
    init: init,
    render: render,
    stats: stats,
    reinitialiserFiltres: function () { etat.filtre = { statut: "", theme: "", raison: "", texte: "" }; etat.limite = PAGE; ["f-statut", "f-theme", "f-raison", "f-texte"].forEach(function (id) { $(id).value = ""; }); },
    utils: { esc: esc, nf: nf, euros: euros, badge: badge }
  };
})();
