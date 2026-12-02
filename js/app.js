/* LeadGuard : orchestration (état partagé, onglets, mode démo) */
(function () {
  "use strict";
  var R = window.LeadGuardRegles;
  function $(id) { return document.getElementById(id); }
  function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var LG = window.LG = {
    jeu: null, ctx: null, resultats: null, seuil: 70, vitesse: 1, ecran: "controle", sourceLibelle: "",
    demoEnCours: false
  };

  /* ---------- Données ---------- */
  LG.analyser = function () {
    LG.ctx = R.creerContexte(LG.jeu);
    LG.resultats = R.analyser(LG.jeu.leads, LG.ctx);
    R.appliquerSeuil(LG.resultats, LG.seuil);
  };

  LG.chargerLeads = function (leads, libelle, estImport) {
    var jeu = window.LEADGUARD_DATA;
    if (estImport) {
      var max = leads.reduce(function (m, l) { var d = new Date(l.date_creation); return isNaN(d) ? m : Math.max(m, d.getTime()); }, 0);
      var ref = Math.max(new Date(window.LEADGUARD_DATA.meta.date_reference).getTime(), max);
      jeu = Object.assign({}, window.LEADGUARD_DATA, { leads: leads, meta: Object.assign({}, window.LEADGUARD_DATA.meta, { date_reference: new Date(ref).toISOString() }) });
    }
    LG.jeu = jeu;
    LG.sourceLibelle = libelle;
    LG.analyser();
    window.Controle.reinitialiserFiltres();
    window.Controle.render(true);
    if (!window.Livraison.enCours()) window.Livraison.reset();
    if (LG.ecran === "reporting") window.Reporting.render();
  };

  LG.surChangement = function (type) {
    if (type !== "livraison" && !window.Livraison.enCours()) window.Livraison.reset();
    if (LG.ecran === "reporting") window.Reporting.render();
  };

  /* ---------- Toast ---------- */
  var toastTimer;
  LG.toast = function (msg, etape, duree) {
    var t = $("toast");
    t.innerHTML = (etape ? '<span class="etape">' + etape + "</span>" : "") + "<span>" + window.Controle.utils.esc(msg) + "</span>";
    t.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("visible"); }, duree || 3200);
  };

  /* ---------- Onglets ---------- */
  function allerA(ecran, sansHash) {
    LG.ecran = ecran;
    document.querySelectorAll(".onglet").forEach(function (b) { b.setAttribute("aria-selected", b.getAttribute("data-ecran") === ecran ? "true" : "false"); });
    document.querySelectorAll(".ecran").forEach(function (s) { s.classList.toggle("actif", s.id === "ecran-" + ecran); });
    window.scrollTo(0, 0);
    if (!sansHash && history.replaceState) history.replaceState(null, "", "#" + ecran);
    if (ecran === "reporting") window.Reporting.render();
  }
  LG.allerA = allerA;

  /* ---------- Mode démo ---------- */
  function surligner(id) {
    var el = $(id);
    if (!el) return;
    el.classList.remove("surligne");
    void el.offsetWidth;
    el.classList.add("surligne");
  }
  function defiler(id) {
    var el = $(id);
    if (!el) return;
    var haut = el.getBoundingClientRect().top + window.scrollY - (window.innerWidth < 768 ? 70 : 120);
    window.scrollTo({ top: haut, behavior: "smooth" });
  }
  async function animerSeuil(de, a) {
    var pas = de < a ? 5 : -5;
    for (var v = de; pas > 0 ? v <= a : v >= a; v += pas) {
      $("seuil").value = v;
      $("seuil").dispatchEvent(new Event("input"));
      await dormir(170);
    }
  }

  async function demo() {
    if (LG.demoEnCours || window.Livraison.enCours()) return;
    LG.demoEnCours = true;
    var btn = $("btn-demo");
    btn.disabled = true;
    btn.querySelector("span").textContent = "Démo en cours…";
    LG.vitesse = 0.55;
    try {
      // 1. Contrôle
      allerA("controle");
      LG.seuil = 70;
      $("seuil").value = 70;
      $("seuil-val").textContent = "70";
      LG.chargerLeads(window.LEADGUARD_DATA.leads, "Jeu de démonstration : 300 leads fictifs", false);
      surligner("kpis-controle");
      LG.toast("Contrôle : 300 leads passent les 7 règles, score et raison pour chacun.", "1/4", 3800);
      await dormir(3000);
      defiler("carte-seuil");
      await dormir(500);
      LG.toast("Monter le seuil : moins de faux positifs, plus de leads en vérification.", "1/4", 3800);
      await animerSeuil(70, 90);
      await dormir(900);
      await animerSeuil(90, 70);
      await dormir(500);

      // 2. Livraison
      allerA("livraison");
      LG.toast("Livraison : routage par client, correspondance des champs, envoi API.", "2/4", 4000);
      await dormir(1200);
      defiler("compteurs-livraison");
      await window.Livraison.livrer();
      await dormir(700);

      // 3. Réparation
      defiler("carte-reparer");
      LG.toast("Réparation : token renouvelé, champ corrigé, panne levée, file rejouée.", "3/4", 4200);
      await dormir(1200);
      await window.Livraison.reparerEtRejouer();
      await dormir(1000);

      // 4. Reporting
      allerA("reporting");
      LG.toast("Reporting du lundi : KPI, alertes et email générés automatiquement.", "4/4", 4200);
      await dormir(2200);
      window.Reporting.genererEmail(false);
      await dormir(1500);
      LG.toast("Démo terminée. Tous les écrans restent manipulables.", null, 3500);
    } finally {
      LG.vitesse = 1;
      LG.demoEnCours = false;
      btn.disabled = false;
      btn.querySelector("span").textContent = "Lancer la démo";
    }
  }

  /* ---------- Démarrage ---------- */
  function demarrer() {
    if (!window.LEADGUARD_DATA) {
      document.querySelector("main").innerHTML = '<div class="carte"><h3>Données introuvables</h3><p>Le fichier data/leads_demo.js est absent. Lancez <code>python3 scripts/generate_leads.py</code>.</p></div>';
      return;
    }
    LG.jeu = window.LEADGUARD_DATA;
    LG.sourceLibelle = "Jeu de démonstration : " + LG.jeu.leads.length + " leads fictifs";
    window.Controle.init();
    window.Livraison.init();
    window.Reporting.init();
    LG.analyser();
    window.Controle.render(true);
    window.Livraison.reset();

    document.querySelectorAll(".onglet").forEach(function (b) {
      b.addEventListener("click", function () { allerA(b.getAttribute("data-ecran")); });
    });
    $("btn-demo").addEventListener("click", demo);
    $("btn-analyser").addEventListener("click", function () {
      LG.analyser();
      window.Controle.render(true);
      if (!window.Livraison.enCours()) window.Livraison.reset();
      LG.toast(LG.resultats.length + " leads contrôlés.");
    });

    var h = (location.hash || "").replace("#", "");
    if (["controle", "livraison", "reporting", "feuille"].indexOf(h) >= 0) allerA(h, true);
    if (/[?&]demo=1/.test(location.search)) setTimeout(demo, 600);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
