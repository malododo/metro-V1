#!/usr/bin/env node
// Tests de src/describe.ts (« décrire une case » et, 10.0, « décrire un widget ») : la logique pure, sans réseau.
// Lancement : node scripts/test-describe.js
// Pas de lanceur de tests TypeScript dans l'appli : esbuild compile le fichier (celui des outils, à défaut celui du projet).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function loadEsbuild() {
  for (const p of ["esbuild", "/opt/npm-tools/node_modules/esbuild"]) {
    try {
      return require(p);
    } catch {}
  }
  console.error("esbuild introuvable (npm i -g esbuild, ou /opt/npm-tools/node_modules)");
  process.exit(2);
}
const esbuild = loadEsbuild();
const out = path.join(os.tmpdir(), `describe-test-${process.pid}.js`);
esbuild.buildSync({ entryPoints: [path.join(__dirname, "..", "src", "describe.ts")], bundle: true, platform: "node", format: "cjs", outfile: out, logLevel: "error" });
const D = require(out);
fs.unlinkSync(out);

// un écran comme celui de Malo : la maison (ligne 12 à Abbesses), le travail (ligne 1), la salle de sport
const ctx = {
  places: [
    { id: "home", name: "Domicile", icon: "house", address: { label: "12 rue des Abbesses", city: "Paris", lat: 48.8845, lon: 2.338 } },
    { id: "work", name: "Travail", icon: "briefcase", address: { label: "1 place de la Défense", city: "Puteaux", lat: 48.892, lon: 2.236 } },
    { id: "gym", name: "Salle de sport", icon: "dumbbell", address: { label: "8 rue Lepic", city: "Paris", lat: 48.885, lon: 2.333 } },
  ],
  main: { station: { name: "Abbesses" }, line: { code: "12", mode: "metro", color: "#007852", text_color: "#FFFFFF" }, place_id: "home" },
  extras: [
    { id: "x2", station: { name: "Pigalle" }, line: { code: "2", mode: "metro", color: "#003CA6", text_color: "#FFFFFF" }, place_id: "home" },
    { id: "x1", station: { name: "La Défense" }, line: { code: "1", mode: "metro", color: "#FFCD00", text_color: "#000000" }, place_id: "work" },
    { id: "xa", station: { name: "Auber" }, line: { code: "A", mode: "rer", color: "#E2231A", text_color: "#FFFFFF" }, place_id: "work" },
  ],
  cities: [{ timezone: "Asia/Tokyo", city: "Tokyo" }],
};
const nice = async (q) => (/nice/.test(q) ? { lat: 43.7, lon: 7.27, name: "Nice" } : null);

let n = 0;
let failed = 0;
async function test(name, fn) {
  n++;
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ÉCHEC  ${name}\n        ${String(e.message).split("\n").join("\n        ")}`);
  }
}

(async () => {
  console.log("describeWidget");
  await test("« mon métro du matin et la météo de la salle de sport » (la maquette)", async () => {
    const r = await D.describeWidget("mon métro du matin et la météo de la salle de sport", ctx);
    assert.equal(r.parts.length, 2);
    const [tr, wx] = r.parts;
    assert.equal(tr.kind, "transit");
    assert.equal(tr.stop, "main");
    assert.equal(tr.station, "Abbesses");
    assert.deepEqual(tr.hours, [5, 12]);
    assert.equal(tr.back, "x1", "le soir, le retour part du travail");
    assert.equal(wx.kind, "weather");
    assert.equal(wx.place, "Salle de sport");
    assert.equal(wx.lat, 48.885);
    assert.deepEqual(r.chips.map((c) => c.kind), ["line", "moment", "weather"]);
    assert.equal(r.chips[0].line.color, "#007852");
    assert.equal(r.chips[1].label, "le matin · 5 h – 12 h");
    assert.deepEqual(r.missed, []);
  });
  await test("une ligne nommée : « le 2 et l'agenda »", async () => {
    const r = await D.describeWidget("le 2 et l’agenda", ctx);
    assert.deepEqual(r.parts.map((p) => p.kind), ["transit", "agenda"]);
    assert.equal(r.parts[0].stop, "x2");
    assert.equal(r.parts[0].back, null, "sans moment ni jour, pas de retour");
  });
  await test("« RER A » : la ligne de l'arrêt Auber", async () => {
    const r = await D.describeWidget("le RER A", ctx);
    assert.equal(r.parts[0].stop, "xa");
    assert.equal(r.chips[0].line.code, "A");
  });
  await test("un lieu sans ligne : « mon trajet du travail le soir »", async () => {
    const r = await D.describeWidget("mon trajet du travail le soir", ctx);
    assert.equal(r.parts[0].stop, "x1");
    assert.deepEqual(r.parts[0].hours, [17, 23]);
    assert.equal(r.parts[0].back, "main", "le matin, le retour est la maison");
  });
  await test("« quand partir » garde l'heure de départ en premier", async () => {
    const r = await D.describeWidget("quand partir pour le 12", ctx);
    assert.equal(r.parts[0].kind, "transit");
    assert.equal(r.parts[0].leave, true);
  });
  await test("la météo d'une ville cherchée : « la météo à Nice »", async () => {
    const r = await D.describeWidget("la météo à Nice", ctx, nice);
    assert.equal(r.parts[0].place, "Nice");
    assert.equal(r.chips[0].label, "Nice");
  });
  await test("la météo sans lieu : celle de chez vous", async () => {
    const r = await D.describeWidget("la météo", ctx);
    assert.equal(r.parts[0].lat, null);
    assert.equal(r.chips[0].label, "Météo");
  });
  await test("info trafic et anniversaires ; l'info trafic ne prend pas de case", async () => {
    const r = await D.describeWidget("info trafic, anniversaires, la météo et le 12", ctx);
    assert.deepEqual(r.parts.map((p) => p.kind), ["alerts", "birthday", "weather", "transit"]);
    assert.deepEqual(r.tooMany, []);
  });
  await test("au-delà de trois cases : dit, pas ajouté", async () => {
    const r = await D.describeWidget("le 12, le 2, la météo et l'agenda", ctx);
    assert.equal(r.parts.length, 3);
    assert.equal(r.tooMany.length, 1);
  });
  await test("ce qu'un widget ne sait pas montrer est dit : « l'heure à Tokyo »", async () => {
    const r = await D.describeWidget("l'heure à Tokyo et l'agenda", ctx);
    assert.deepEqual(r.parts.map((p) => p.kind), ["agenda"]);
    assert.equal(r.notInWidget.length, 1);
  });
  await test("des mots inconnus sont rendus tels quels", async () => {
    const r = await D.describeWidget("bla bla", ctx);
    assert.equal(r.parts.length, 0);
    assert.deepEqual(r.missed, ["bla bla"]);
  });
  await test("sans trajet réglé, « mon métro » le dit", async () => {
    const r = await D.describeWidget("mon métro", { ...ctx, main: null, extras: [] });
    assert.equal(r.parts.length, 0);
    assert.equal(r.noStop, true);
  });
  await test("en anglais : « my morning metro and the weather at the gym »", async () => {
    const r = await D.describeWidget("my morning metro and the weather at the gym", ctx);
    assert.deepEqual(r.parts.map((p) => p.kind), ["transit", "weather"]);
    assert.deepEqual(r.parts[0].hours, [5, 12]);
    assert.equal(r.parts[1].place, "Salle de sport");
  });
  await test("les jours : « le 12 en semaine » ; deux fois la même ligne ne fait qu'une case", async () => {
    const r = await D.describeWidget("le 12 en semaine et la ligne 12", ctx);
    assert.equal(r.parts.length, 1);
    assert.deepEqual(r.parts[0].days, [0, 1, 2, 3, 4]);
    assert.equal(r.chips.find((c) => c.kind === "days").label, "en semaine");
  });
  await test("V11 : « en grand sur fond noir » — deux pastilles, et rien de « pas compris »", async () => {
    const r = await D.describeWidget("mon métro du matin et la météo, en grand sur fond noir", ctx);
    assert.equal(r.big, true);
    assert.equal(r.dark, true);
    assert.deepEqual(r.chips.slice(-2).map((c) => c.label), ["En grand", "Fond noir"]);
    assert.deepEqual(r.missed, []);
    assert.equal(r.parts.length, 2);
  });
  await test("V11 : sans ces mots, ni grand ni noir", async () => {
    const r = await D.describeWidget("le 12 et la météo", ctx);
    assert.equal(r.big, false);
    assert.equal(r.dark, false);
  });

  console.log("activeStop");
  const part = { kind: "transit", stop: "main", station: "Abbesses", line: null, hours: [5, 12], days: [0, 1, 2, 3, 4], back: "x1" };
  await test("le matin d'un jour de semaine : l'aller", () => {
    assert.deepEqual(D.activeStop(part, new Date(2026, 10, 12, 8, 30)), { stop: "main", away: false }); // jeudi
  });
  await test("le soir : le retour", () => {
    assert.deepEqual(D.activeStop(part, new Date(2026, 10, 12, 18, 30)), { stop: "x1", away: true });
  });
  await test("le samedi matin : le retour aussi (pas un jour choisi)", () => {
    assert.deepEqual(D.activeStop(part, new Date(2026, 10, 14, 8, 30)), { stop: "x1", away: true });
  });
  await test("sans retour connu : toujours la même ligne", () => {
    assert.deepEqual(D.activeStop({ ...part, back: null }, new Date(2026, 10, 12, 22, 0)), { stop: "main", away: false });
  });
  await test("des heures qui passent minuit (22 h – 2 h)", () => {
    assert.equal(D.activeStop({ ...part, days: null, hours: [22, 2] }, new Date(2026, 10, 12, 23, 0)).away, false);
    assert.equal(D.activeStop({ ...part, days: null, hours: [22, 2] }, new Date(2026, 10, 12, 12, 0)).away, true);
  });

  console.log("describeTiles (l'éditeur de l'écran ne change pas)");
  await test("« mon trajet du mardi et la météo de la salle de sport »", async () => {
    const r = await D.describeTiles("mon trajet du mardi et la météo de la salle de sport", ctx);
    assert.deepEqual(r.tiles.map((t) => t.type), ["transit", "weather"]);
    assert.deepEqual(r.tiles[0].settings.days, [1]);
    assert.equal(r.tiles[1].settings.city, "Salle de sport");
  });

  console.log(failed ? `\n${failed} échec(s) sur ${n}` : `\n${n} tests, tous bons`);
  process.exit(failed ? 1 : 0);
})();
