// Vérifie que le moteur de règles retrouve les anomalies injectées par le générateur.
// Usage : node scripts/verifier_regles.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const racine = path.join(__dirname, "..");
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(racine, "js/regles.js"), "utf8"), sandbox);
const R = sandbox.window.LeadGuardRegles;

const jeu = JSON.parse(fs.readFileSync(path.join(racine, "data/leads_demo.json"), "utf8"));
const verite = JSON.parse(fs.readFileSync(path.join(racine, "data/anomalies_injectees.json"), "utf8"));

const res = R.appliquerSeuil(R.analyser(jeu.leads, R.creerContexte(jeu)), 70);
const attendu = { email: "email", telephone: "telephone", consentement: "consentement", robot: "robot",
  doublon: "doublon", doublon_historique: "doublon", ancien: "fraicheur", zone: "coherence" };

let manques = 0;
const parStatut = {};
res.forEach((r) => {
  parStatut[r.statut] = (parStatut[r.statut] || 0) + 1;
  const a = verite[r.lead.id];
  if (a && !r.raisons.some((x) => x.code === attendu[a])) {
    manques++;
    console.log("Non détecté :", r.lead.id, a, r.raisons.map((x) => x.texte).join(" | "));
  }
});
const fauxPositifsBloquants = res.filter((r) => !verite[r.lead.id] && r.bloquant);
fauxPositifsBloquants.forEach((r) => console.log("Rejet sans anomalie injectée :", r.lead.id, r.raisons.map((x) => x.texte).join(" | ")));

console.log("Statuts au seuil 70 :", parStatut);
console.log("Anomalies non détectées :", manques, "· rejets sans anomalie injectée :", fauxPositifsBloquants.length);
const scores = res.filter((r) => !r.bloquant && !r.aVerifier).map((r) => r.score);
const hist = {};
scores.forEach((s) => (hist[s] = (hist[s] || 0) + 1));
console.log("Distribution des scores (leads sans blocage) :", hist);
process.exit(manques ? 1 : 0);
