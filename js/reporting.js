/* Écran 3 : reporting du lundi */
(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }
  function U() { return window.Controle.utils; }
  var graphs = {};

  // Litige simulé : taux de base par thématique (retours clients), modulé par
  // le score des leads livrés. Plus le seuil est haut, moins il y a de litiges.
  var BASE_LITIGE = {
    "Défiscalisation": 10.2, "Immobilier": 4.3, "Crédit": 5.2, "Assurance": 3.1, "Travaux": 5.2,
    "Habitat": 5.9, "Création de site web": 2.2, "Standard téléphonique": 2.4
  };
  function facteurScore(s) { return s >= 100 ? 0.6 : s >= 90 ? 0.9 : s >= 80 ? 1.3 : s >= 70 ? 1.8 : 2.4; }

  function numSemaine(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var jour = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - jour);
    var debut = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - debut) / 86400000 + 1) / 7);
  }

  /* ---------- Calcul des indicateurs ---------- */
  function calculer() {
    var jeu = LG.jeu, prix = jeu.meta.prix_vente, transfo = jeu.meta.taux_transformation;
    var clientsCfg = {};
    jeu.clients.forEach(function (c) { clientsCfg[c.nom] = c; });

    // Livrés = leads OK, dans la limite du plafond quotidien de chaque client
    var reserve = {};
    var parTheme = {}, parClient = {};
    function th(t) {
      return parTheme[t] || (parTheme[t] = { generes: 0, livres: 0, rejetes: 0, verif: 0, cout: 0, ca: 0, litigeAttendu: 0, scoreLivres: 0 });
    }
    function cl(c) { return parClient[c] || (parClient[c] = { livres: 0, ca: 0, cout: 0 }); }
    var tries = LG.resultats.slice().sort(function (a, b) { return String(a.lead.date_creation).localeCompare(String(b.lead.date_creation)); });
    tries.forEach(function (r) {
      var l = r.lead, t = th(l.thematique), c = cl(l.client_cible);
      t.generes++;
      t.cout += l.cout_acquisition || 0;
      c.cout += l.cout_acquisition || 0;
      if (r.statut === "Rejeté") { t.rejetes++; return; }
      if (r.statut === "À vérifier") { t.verif++; return; }
      var cfg = clientsCfg[l.client_cible];
      reserve[l.client_cible] = (reserve[l.client_cible] || 0) + 1;
      if (cfg && reserve[l.client_cible] > cfg.plafond_quotidien) return;
      var p = prix[l.thematique] || 30;
      t.livres++; t.ca += p; t.scoreLivres += r.score;
      t.litigeAttendu += (BASE_LITIGE[l.thematique] || 4) / 100 * facteurScore(r.score);
      c.livres++; c.ca += p;
    });

    var themes = Object.keys(parTheme).sort(function (a, b) { return parTheme[b].generes - parTheme[a].generes; });
    themes.forEach(function (t) {
      var x = parTheme[t];
      x.tauxLitige = x.livres ? x.litigeAttendu / x.livres * 100 : 0;
      x.litiges = Math.round(x.litigeAttendu);
      x.transfo = (transfo[t] || 0.1) * 100;
      x.marge = x.ca - x.cout;
    });

    // Historique : 7 semaines + semaine en cours
    var semaines = jeu.historique_semaines.map(function (s) {
      var agg = { label: "S" + numSemaine(new Date(s.semaine)), generes: 0, livres: 0, rejetes: 0, cout: 0, ca: 0, litiges: 0, transfo: 0, parTheme: s.par_thematique };
      Object.keys(s.par_thematique).forEach(function (t) {
        var v = s.par_thematique[t];
        agg.generes += v.generes; agg.livres += v.livres; agg.rejetes += v.rejetes;
        agg.cout += v.cout_acquisition; agg.ca += v.chiffre_affaires;
        agg.litiges += v.livres * v.taux_litige / 100;
        agg.transfo += v.livres * v.taux_transformation;
      });
      agg.tauxLitige = agg.livres ? agg.litiges / agg.livres * 100 : 0;
      agg.tauxTransfo = agg.livres ? agg.transfo / agg.livres * 100 : 0;
      return agg;
    });

    var cur = { label: "S" + numSemaine(new Date(jeu.meta.date_reference)), generes: 0, livres: 0, rejetes: 0, verif: 0, cout: 0, ca: 0, litiges: 0, transfo: 0 };
    themes.forEach(function (t) {
      var x = parTheme[t];
      cur.generes += x.generes; cur.livres += x.livres; cur.rejetes += x.rejetes; cur.verif += x.verif;
      cur.cout += x.cout; cur.ca += x.ca; cur.litiges += x.litigeAttendu; cur.transfo += x.livres * x.transfo / 100;
    });
    cur.tauxLitige = cur.livres ? cur.litiges / cur.livres * 100 : 0;
    cur.tauxTransfo = cur.livres ? cur.transfo / cur.livres * 100 : 0;
    [cur].concat(semaines).forEach(function (s) {
      s.tauxRejet = s.generes ? s.rejetes / s.generes * 100 : 0;
      s.cpl = s.generes ? s.cout / s.generes : 0;
      s.marge = s.ca - s.cout;
      s.tauxMarge = s.ca ? s.marge / s.ca * 100 : 0;
    });

    // Moyenne 4 semaines du taux de litige par thématique
    var moy4 = {};
    themes.forEach(function (t) {
      var vals = semaines.slice(-4).map(function (s) { return s.parTheme[t] ? s.parTheme[t].taux_litige : null; }).filter(function (v) { return v != null; });
      moy4[t] = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0;
    });

    // Raisons de rejet
    var raisons = {};
    var nbRejetes = 0;
    LG.resultats.forEach(function (r) {
      if (r.statut !== "Rejeté") return;
      nbRejetes++;
      var vus = {};
      r.raisons.forEach(function (x) { if (x.niveau === "bloquant" && !vus[x.code]) { vus[x.code] = 1; raisons[x.code] = (raisons[x.code] || 0) + 1; } });
    });
    var topRaisons = Object.keys(raisons).map(function (k) { return { code: k, n: raisons[k] }; }).sort(function (a, b) { return b.n - a.n; });

    // Rejet par site source
    var sites = {};
    LG.resultats.forEach(function (r) {
      var s = sites[r.lead.site_source] || (sites[r.lead.site_source] = { n: 0, rej: 0, raisons: {} });
      s.n++;
      if (r.statut === "Rejeté") {
        s.rej++;
        var b = r.raisons.filter(function (x) { return x.niveau === "bloquant"; })[0];
        if (b) s.raisons[b.code] = (s.raisons[b.code] || 0) + 1;
      }
    });

    return { cur: cur, semaines: semaines, prec: semaines[semaines.length - 1], parTheme: parTheme, themes: themes, parClient: parClient, moy4: moy4, topRaisons: topRaisons, nbRejetes: nbRejetes, sites: sites };
  }

  function alertes(d) {
    var a = [];
    d.themes.forEach(function (t) {
      var x = d.parTheme[t];
      var ecart = x.tauxLitige - d.moy4[t];
      if (x.livres >= 5 && ecart >= 1.5) {
        a.push({ niv: "", titre: "Taux de litige en hausse sur " + t, texte: U().nf(x.tauxLitige, 1) + " % cette semaine contre " + U().nf(d.moy4[t], 1) + " % en moyenne sur 4 semaines. Action : remonter le seuil sur cette thématique et auditer les sites sources." });
      }
    });
    Object.keys(d.sites).forEach(function (s) {
      var x = d.sites[s];
      if (x.n >= 12 && x.rej / x.n >= 0.42) {
        var principale = Object.keys(x.raisons).sort(function (p, q) { return x.raisons[q] - x.raisons[p]; })[0];
        a.push({ niv: "attention", titre: "Site source " + s + " : " + Math.round(x.rej / x.n * 100) + " % de rejet", texte: "Raison principale : " + window.LeadGuardRegles.libelleRaison(principale).toLowerCase() + ". À voir avec l'équipe acquisition." });
      }
    });
    var consent = d.topRaisons.filter(function (r) { return r.code === "consentement"; })[0];
    if (consent) a.push({ niv: "info", titre: consent.n + " leads bloqués faute de preuve de consentement complète", texte: "Obligatoire pour le démarchage téléphonique B2C depuis le 11 août 2026 : ces leads ne sont pas livrés." });
    var liv = window.Livraison.resume();
    if (liv && liv.file) a.push({ niv: "attention", titre: liv.file + " leads en file d'attente côté API", texte: "Clients concernés : " + liv.clientsEnErreur.join(", ") + ". Voir l'écran Livraison pour corriger et rejouer." });
    var margeBasse = Object.keys(d.parClient).filter(function (c) { var x = d.parClient[c]; return x.ca > 0 && (x.ca - x.cout) / x.ca < 0.2; });
    margeBasse.forEach(function (c) {
      var x = d.parClient[c];
      a.push({ niv: "attention", titre: "Marge faible sur " + c, texte: "Taux de marge de " + U().nf((x.ca - x.cout) / x.ca * 100, 0) + " % : trop de leads achetés pour ce client finissent rejetés ou au-delà de son plafond." });
    });
    return a;
  }

  /* ---------- Rendu ---------- */
  function delta(cur, prec, inverse, suffixe, dec) {
    if (prec == null || !isFinite(prec)) return "";
    var diff = cur - prec;
    if (Math.abs(diff) < Math.pow(10, -(dec || 0)) / 2) return "stable vs S-1";
    var hausse = diff > 0;
    var bon = inverse ? !hausse : hausse;
    return '<span class="' + (bon ? "delta-baisse" : "delta-hausse") + '">' + (hausse ? "▲ " : "▼ ") + U().nf(Math.abs(diff), dec || 0) + (suffixe || "") + "</span> vs S-1";
  }
  function kpi(lib, val, sous, cls) {
    return '<div class="kpi ' + (cls || "") + '"><div class="kpi-lib">' + lib + '</div><div class="kpi-val">' + val + '</div><div class="kpi-sous">' + (sous || "&nbsp;") + "</div></div>";
  }

  function renderKpis(d) {
    var c = d.cur, p = d.prec, nf = U().nf;
    $("kpis-reporting").className = "kpis k4";
    $("kpis-reporting").innerHTML =
      kpi("Leads générés", nf(c.generes), delta(c.generes, p.generes)) +
      kpi("Leads livrés", nf(c.livres), delta(c.livres, p.livres)) +
      kpi("Taux de rejet", nf(c.tauxRejet, 1) + " %", delta(c.tauxRejet, p.tauxRejet, true, " pt", 1)) +
      kpi("CPL (coût par lead)", nf(c.cpl, 2) + " €", delta(c.cpl, p.cpl, true, " €", 2)) +
      kpi("Chiffre d'affaires", U().euros(c.ca), delta(c.ca, p.ca, false, " €")) +
      kpi("Marge", U().euros(c.marge), "taux de marge " + nf(c.tauxMarge, 1) + " %", "accent") +
      kpi("Taux de litige", nf(c.tauxLitige, 1) + " %", delta(c.tauxLitige, p.tauxLitige, true, " pt", 1)) +
      kpi("Transformation client", nf(c.tauxTransfo, 1) + " %", "simulée, retours clients");
    $("reporting-intro").textContent = "Semaine " + c.label + " : lot analysé au seuil " + LG.seuil + ", comparé aux 7 semaines précédentes. Prix de vente et coûts fictifs.";
  }

  function renderAlertes(d) {
    var a = alertes(d);
    $("alertes").innerHTML = a.length ? a.map(function (x) {
      return '<div class="alerte ' + x.niv + '"><span>' + (x.niv === "info" ? "ℹ" : "⚠") + "</span><div><b>" + U().esc(x.titre) + "</b><br>" + U().esc(x.texte) + "</div></div>";
    }).join("") : '<p class="vide-msg">Aucune alerte cette semaine.</p>';
    return a;
  }

  function renderTopRaisons(d) {
    var top = d.topRaisons.slice(0, 3);
    $("top-raisons").innerHTML = top.map(function (r, i) {
      var pct = d.nbRejetes ? r.n / d.nbRejetes * 100 : 0;
      return '<li><div class="l"><span>' + (i + 1) + ". " + U().esc(window.LeadGuardRegles.libelleRaison(r.code)) + "</span><b>" + r.n + " · " + U().nf(pct, 0) + ' % des rejets</b></div><div class="b"><i style="width:' + pct + '%"></i></div></li>';
    }).join("") || '<li class="vide-msg">Aucun rejet.</li>';
    $("tbody-litiges").innerHTML = d.themes.map(function (t) {
      var x = d.parTheme[t], e = x.tauxLitige - d.moy4[t];
      return "<tr><td>" + U().esc(t) + '</td><td class="num">' + U().nf(x.tauxLitige, 1) + ' %</td><td class="num">' + U().nf(d.moy4[t], 1) + ' %</td><td class="num ' + (e >= 1.5 ? "delta-hausse" : e <= -0.5 ? "delta-baisse" : "") + '">' + (e > 0 ? "+" : "") + U().nf(e, 1) + " pt</td></tr>";
    }).join("");
  }

  function graphique(id, config) {
    if (typeof Chart === "undefined") return;
    if (graphs[id]) graphs[id].destroy();
    graphs[id] = new Chart($(id), config);
  }

  function renderGraphs(d) {
    if (typeof Chart === "undefined") return;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = "#616161";
    var mobile = window.innerWidth < 768;
    var courts = { "Création de site web": "Site web (B2B)", "Standard téléphonique": "Standard tél. (B2B)", "Défiscalisation": "Défiscalisation" };

    graphique("g-themes", {
      type: "bar",
      data: {
        labels: d.themes.map(function (t) { return courts[t] || t; }),
        datasets: [
          { label: "Livrés", data: d.themes.map(function (t) { return d.parTheme[t].livres; }), backgroundColor: "#273038" },
          { label: "À vérifier ou reportés", data: d.themes.map(function (t) { var x = d.parTheme[t]; return x.generes - x.livres - x.rejetes; }), backgroundColor: "#f0a020" },
          { label: "Rejetés", data: d.themes.map(function (t) { return d.parTheme[t].rejetes; }), backgroundColor: "#e30613" }
        ]
      },
      options: {
        indexAxis: mobile ? "y" : "x", maintainAspectRatio: false, animation: { duration: 400 },
        scales: { x: { stacked: true, grid: { display: !mobile } }, y: { stacked: true, grid: { display: mobile ? false : true } } },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } }
      }
    });

    var toutes = d.semaines.concat([d.cur]);
    graphique("g-evolution", {
      type: "bar",
      data: {
        labels: toutes.map(function (s, i) { return i === toutes.length - 1 ? s.label + " (lot)" : s.label; }),
        datasets: [
          { type: "bar", label: "Livrés", data: toutes.map(function (s) { return s.livres; }), backgroundColor: "#273038", stack: "v", yAxisID: "y" },
          { type: "bar", label: "Rejetés", data: toutes.map(function (s) { return s.rejetes; }), backgroundColor: "#f4a3a8", stack: "v", yAxisID: "y" },
          { type: "line", label: "Taux de litige (%)", data: toutes.map(function (s) { return +s.tauxLitige.toFixed(2); }), borderColor: "#1863dc", backgroundColor: "#1863dc", yAxisID: "y2", tension: .3, pointRadius: 3, borderWidth: 2.5, order: -1 }
        ]
      },
      options: {
        maintainAspectRatio: false, animation: { duration: 400 },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, title: { display: !mobile, text: "leads" } },
          y2: { position: "right", grid: { display: false }, min: 0, suggestedMax: 10, title: { display: !mobile, text: "litige %" }, ticks: { callback: function (v) { return v + " %"; } } }
        },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } }
      }
    });

    var clients = Object.keys(d.parClient).sort(function (a, b) { return (d.parClient[b].ca - d.parClient[b].cout) - (d.parClient[a].ca - d.parClient[a].cout); });
    graphique("g-clients", {
      type: "bar",
      data: {
        labels: clients,
        datasets: [
          { label: "Marge (€)", data: clients.map(function (c) { return Math.round(d.parClient[c].ca - d.parClient[c].cout); }), backgroundColor: clients.map(function (c) { var x = d.parClient[c]; return x.ca && (x.ca - x.cout) / x.ca < 0.2 ? "#e30613" : "#273038"; }) },
          { label: "Coût d'acquisition (€)", data: clients.map(function (c) { return Math.round(d.parClient[c].cout); }), backgroundColor: "#c9cdd1" }
        ]
      },
      options: {
        indexAxis: "y", maintainAspectRatio: false, animation: { duration: 400 },
        scales: { x: { stacked: true, ticks: { callback: function (v) { return v + " €"; } } }, y: { stacked: true, grid: { display: false } } },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 12 } },
          tooltip: { callbacks: { afterBody: function (items) { var x = d.parClient[items[0].label]; return "Taux de marge : " + U().nf(x.ca ? (x.ca - x.cout) / x.ca * 100 : 0, 1) + " %"; } } }
        }
      }
    });
  }

  function render() {
    if (!LG.resultats) return;
    var d = calculer();
    LG.dernierReporting = d;
    renderKpis(d);
    renderAlertes(d);
    renderTopRaisons(d);
    renderGraphs(d);
    if (!$("carte-email").hidden) genererEmail(true);
  }

  /* ---------- Email du lundi ---------- */
  function genererEmail(silencieux) {
    var d = LG.dernierReporting || calculer();
    var c = d.cur, p = d.prec, nf = U().nf;
    var a = alertes(d);
    var nbAlertes = a.filter(function (x) { return x.niv !== "info"; }).length;
    var objet = "[LeadGuard] Reporting " + c.label + " : " + nf(c.livres) + " leads livrés, marge " + nf(c.tauxMarge, 0) + " %" + (nbAlertes ? ", " + nbAlertes + " alerte" + (nbAlertes > 1 ? "s" : "") : "");
    var lignes = [
      "<b>" + nf(c.generes) + "</b> leads générés, <b>" + nf(c.livres) + "</b> livrés (" + (c.livres >= p.livres ? "+" : "") + nf(c.livres - p.livres) + " vs " + p.label + ").",
      "Taux de rejet avant livraison : <b>" + nf(c.tauxRejet, 1) + " %</b> ; première cause : " + (d.topRaisons[0] ? window.LeadGuardRegles.libelleRaison(d.topRaisons[0].code).toLowerCase() : "aucune") + ".",
      "CPL : <b>" + nf(c.cpl, 2) + " €</b> · chiffre d'affaires : <b>" + U().euros(c.ca) + "</b>.",
      "Marge : <b>" + U().euros(c.marge) + "</b>, soit <b>" + nf(c.tauxMarge, 1) + " %</b> du chiffre d'affaires.",
      "Taux de litige : <b>" + nf(c.tauxLitige, 1) + " %</b> · transformation client : <b>" + nf(c.tauxTransfo, 1) + " %</b>."
    ];
    var tableau = '<div class="table-wrap"><table><thead><tr><th>Thématique</th><th class="num">Livrés</th><th class="num">Rejet</th><th class="num">CA</th><th class="num">Litige</th></tr></thead><tbody>' +
      d.themes.map(function (t) {
        var x = d.parTheme[t];
        return "<tr><td>" + U().esc(t) + '</td><td class="num">' + x.livres + '</td><td class="num">' + nf(x.generes ? x.rejetes / x.generes * 100 : 0, 0) + ' %</td><td class="num">' + U().euros(x.ca) + '</td><td class="num">' + nf(x.tauxLitige, 1) + " %</td></tr>";
      }).join("") + "</tbody></table></div>";
    var lundi = new Date(LG.jeu.meta.date_reference);
    lundi.setDate(lundi.getDate() + ((8 - lundi.getDay()) % 7 || 7));
    $("email").innerHTML =
      '<div class="email-tete">' +
      "<div><span>De</span><b>LeadGuard &lt;reporting@leadguard.example&gt;</b></div>" +
      "<div><span>À</span>direction-commerciale@entreprise.example ; back-office@entreprise.example</div>" +
      "<div><span>Envoi</span>" + lundi.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) + " à 07:00 (n8n)</div>" +
      '<div class="email-objet">' + U().esc(objet) + "</div></div>" +
      '<div class="email-corps"><p>Bonjour,</p><p style="margin-top:8px">Voici le résumé de la semaine ' + c.label + " :</p><ul>" + lignes.map(function (l) { return "<li>" + l + "</li>"; }).join("") + "</ul>" +
      (a.length ? "<p><b>Alertes</b></p><ul>" + a.map(function (x) { return "<li>" + (x.niv === "info" ? "" : "⚠ ") + U().esc(x.titre) + ".</li>"; }).join("") + "</ul>" : "") +
      "<p><b>Détail par thématique</b></p>" + tableau +
      '<div class="pj">📎 reporting_' + c.label + '.csv</div>' +
      '<p class="muted" style="margin-top:12px;font-size:.82rem">Message envoyé automatiquement chaque lundi à 7h. Sources : API HubSpot et back-office (SQL).</p></div>';
    $("carte-email").hidden = false;
    if (!silencieux) {
      $("carte-email").classList.remove("surligne");
      void $("carte-email").offsetWidth;
      $("carte-email").classList.add("surligne");
      $("carte-email").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  /* ---------- Export CSV ---------- */
  function exporter() {
    var d = LG.dernierReporting || calculer();
    var lignes = [["semaine", "thematique", "leads_generes", "leads_livres", "leads_rejetes", "taux_rejet_pct", "cpl_eur", "chiffre_affaires_eur", "cout_acquisition_eur", "marge_eur", "taux_litige_pct", "taux_transformation_pct"]];
    function f(n, dec) { return Number(n).toFixed(dec).replace(".", ","); }
    d.semaines.forEach(function (s) {
      Object.keys(s.parTheme).forEach(function (t) {
        var v = s.parTheme[t];
        lignes.push([s.label, t, v.generes, v.livres, v.rejetes, f(v.rejetes / v.generes * 100, 1), f(v.cout_acquisition / v.generes, 2), f(v.chiffre_affaires, 2), f(v.cout_acquisition, 2), f(v.chiffre_affaires - v.cout_acquisition, 2), f(v.taux_litige, 1), f(v.taux_transformation * 100, 1)]);
      });
    });
    d.themes.forEach(function (t) {
      var x = d.parTheme[t];
      lignes.push([d.cur.label, t, x.generes, x.livres, x.rejetes, f(x.generes ? x.rejetes / x.generes * 100 : 0, 1), f(x.generes ? x.cout / x.generes : 0, 2), f(x.ca, 2), f(x.cout, 2), f(x.marge, 2), f(x.tauxLitige, 1), f(x.transfo, 1)]);
    });
    var csv = "﻿" + lignes.map(function (l) { return l.map(function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(";"); }).join("\r\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "reporting_" + d.cur.label + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    LG.toast("Export CSV téléchargé : " + a.download);
  }

  function init() {
    $("btn-rapport").addEventListener("click", function () { genererEmail(false); });
    $("btn-export").addEventListener("click", exporter);
    // Les graphiques changent d'orientation sous 768 px : on ne redessine
    // qu'au passage de ce seuil (pas à chaque défilement sur mobile).
    var t, mobile = window.innerWidth < 768;
    window.addEventListener("resize", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var m = window.innerWidth < 768;
        if (m !== mobile) { mobile = m; if (LG.ecran === "reporting") render(); }
      }, 250);
    });
  }

  window.Reporting = { init: init, render: render, genererEmail: genererEmail, calculer: calculer };
})();
