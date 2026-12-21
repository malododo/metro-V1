// V10 — chasse aux bugs : tests des calculs purs, sans dépendance.
//   node --experimental-strip-types scripts/test-bugs.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { CRASH_MAX, makeCrash, pushCrash } from "../src/crashLog.ts";
import { NET_RULES_JS } from "../src/map/netRules.ts";
import { STOPS_RULES_JS } from "../src/map/stopsRules.ts";
import { pinKind, pinTarget } from "../src/pinStatus.ts";
import { scrub } from "../src/scrub.ts";
import { singleFlight } from "../src/singleFlight.ts";
import { addDays, tomorrow } from "../src/dates.ts";
import { hhmmAt, recountEntry, recountView } from "../src/recount.ts";

// ---- Point 3 : l'écran du code PIN seulement quand le serveur parle vraiment du code
assert.equal(pinKind("/devices/ABC123", 403, "PIN required"), "required");
assert.equal(pinKind("/dashboard/ABC123", 403, ""), "required");
assert.equal(pinKind("/devices/ABC123", 429, "Too many attempts"), "locked");
// le bug : un 429 « Slow down » (codes inconnus, 4G partagée) ouvrait l'écran du code
assert.equal(pinKind("/devices/ABC123", 429, "Slow down"), null);
assert.equal(pinKind("/devices/ABC123", 429, ""), null);
// hors des routes protégées, jamais
assert.equal(pinKind("/account/login", 429, "Too many attempts"), null);
assert.equal(pinKind("/map/stops?lat=1", 403, "PIN required"), null);
assert.equal(pinKind("/devices/ABC123", 404, "Device not found"), null);
assert.equal(pinKind("/devices/ABC123", 410, "Cet écran a été supprimé"), null);

// le code PIN de l'écran visé par la demande (file des réglages hors ligne)
assert.equal(pinTarget("/devices/K7Q2ZP/places/p1"), "K7Q2ZP");
assert.equal(pinTarget("/devices/k7q2zp"), "K7Q2ZP");
assert.equal(pinTarget("/dashboard/ABC123?view=1"), "ABC123");
assert.equal(pinTarget("/devices"), null);
assert.equal(pinTarget("/devices/TOOLONG1/x"), null);
assert.equal(pinTarget("/account/me"), null);

// ---- Point 6 : une version partielle du réseau (« loading ») ne remplace jamais une version complète
// (le code exact posé dans la page de la carte)
const { netReplace, netUseStored, netExtras, netExtrasSig } = new Function(`${NET_RULES_JS}; return { netReplace, netUseStored, netExtras, netExtrasSig };`)();
const lines = (n) => Array.from({ length: n }, (_, i) => ({ properties: { kind: "line", id: `L${i}` } }));
const full = { data: lines(40), full: true };
const partial = { data: lines(12), full: false };
assert.equal(netReplace(undefined, { features: lines(12), loading: true }), true); // rien d'affiché : mieux que vide
assert.equal(netReplace(full, { features: lines(12), loading: true }), false); // le bug : la complète était remplacée
assert.equal(netReplace(full, { features: lines(41), loading: false }), true); // une complète plus récente : oui
assert.equal(netReplace(partial, { features: lines(40), loading: false }), true);
assert.equal(netReplace(partial, { features: lines(20), loading: true }), true); // partielle plus fournie
assert.equal(netReplace(partial, { features: lines(5), loading: true }), false);
assert.equal(netReplace(undefined, { features: [], loading: true }), false);
assert.equal(netReplace(full, { features: [], loading: false }), true); // complète et vide (aucun réseau lourd ici)
// la version gardée sur le téléphone : seulement si la carte n'a pas déjà mieux
assert.equal(netUseStored(undefined, { features: lines(40) }), true);
assert.equal(netUseStored(partial, { features: lines(40) }), true); // arrivée après une partielle : elle la remplace
assert.equal(netUseStored(full, { features: lines(40) }), false);
assert.equal(netUseStored(undefined, { features: [] }), false);

// ---- Fluidité : le réseau entier n'est renvoyé à la carte que si les stations en plus changent vraiment
const known = { "idfmap:nation": 1, "idfmap:bastille": 1 };
const app1 = [{ id: "idfmap:nation", big: true }, { id: "idfmap:bus1", big: false }, { id: "gtfs:x:9", big: true }, { id: "gtfs:x:9", big: true }];
assert.deepEqual(netExtras(app1, known).map((x) => x.id), ["gtfs:x:9"]); // ni connue, ni arrêt de bus, ni doublon
const app2 = [{ id: "idfmap:bastille", big: true }, { id: "gtfs:x:9", big: true }, { id: "idfmap:bus7", big: false }];
assert.equal(netExtrasSig(netExtras(app1, known)), netExtrasSig(netExtras(app2, known))); // autres arrêts, mêmes stations en plus : rien à renvoyer
assert.notEqual(netExtrasSig(netExtras(app1, known)), netExtrasSig(netExtras([{ id: "gtfs:y:1", big: true }], known)));
assert.deepEqual(netExtras(null, known), []);

// ---- Point 4 : les plantages, gardés sans rien de personnel
const clean = (x) => scrub(x, "K7Q2ZP");
const err = new TypeError("Impossible de lire « lat » pour malo@exemple.fr (écran K7Q2ZP), jeton abcdef0123456789ABCDEF42");
err.stack = Array.from({ length: 40 }, (_, i) => `at f${i} (app.bundle:1:${i})`).join("\n");
const c = makeCrash(err, "render", "/lieu?id=12&adresse=12 rue des Abbesses", "10.0.4", "android 35", 1000, clean);
assert.equal(c.kind, "render");
assert.equal(c.where, "/lieu"); // jamais les paramètres de la page (une adresse, un lieu)
assert.ok(c.msg.startsWith("TypeError: Impossible de lire"));
assert.ok(!c.msg.includes("malo@") && !c.msg.includes("K7Q2ZP") && !c.msg.includes("abcdef0123456789ABCDEF42"));
assert.equal(c.stack.split("\n").length, 12);
assert.equal(makeCrash("boum", "global", "", "", "", 1, clean).msg, "boum");
assert.equal(makeCrash(null, "fatal", "/x", "1", "ios", 1, clean).msg, "null");
assert.ok(makeCrash({ message: "x".repeat(900) }, "global", "/x", "1", "ios", 1, clean).msg.length <= 300);
// le même plantage répété est compté, pas recopié ; 20 au plus, les plus récents
let log = [];
log = pushCrash(log, c);
log = pushCrash(log, { ...c, at: 2000 });
assert.equal(log.length, 1);
assert.equal(log[0].count, 2);
assert.equal(log[0].at, 2000);
log = pushCrash(log, { ...c, at: 2000 + 3600_001 }); // plus d'une heure après : un nouveau
assert.equal(log.length, 2);
for (let i = 0; i < 30; i++) log = pushCrash(log, { ...c, msg: `E${i}`, at: 10_000 + i });
assert.equal(log.length, CRASH_MAX);
assert.equal(log[log.length - 1].msg, "E29");
// scrub : ce que « Signaler un souci » utilisait déjà
assert.equal(scrub("voir https://x.fr/a?token=1 et password=abc", null), "voir [lien retiré] et password : [retiré]");

// ---- Point 5 : les arrêts trouvés par la page de la carte dans le fichier de la région (même calcul que /api/map/stops)
const R = new Function(`${STOPS_RULES_JS}; return { stopsNear, stopsCovers, stopsFind, stopsIndexAdd, stopsStale, stopsUrl, STOPS_KEEP };`)();
const dump = {
  rank: ["metro", "rer", "train", "tram", "bus"],
  nets: [{ id: "idf", n: 4, bbox: [2.36, 48.84, 2.40, 48.86] }],
  lines: [["line:M1", "1", "#FFBE00", "#000000", "metro"], ["line:B20", "20", "#0055C8", "#FFFFFF", "bus"], ["line:RA", "A", "#E3051C", "#FFFFFF", "rer"]],
  st: [
    ["idfmap:bus1", "Arrêt tout près", 48.8484, 2.3960, [1]],
    ["idfmap:nation", "Nation", 48.8483, 2.3959 + 0.004, [0, 2, 1]], // ~290 m ; lignes déjà rangées par le serveur
    ["idfmap:loin", "Bastille", 48.8531, 2.3691, [0]], // ~2 km
    ["idfmap:vide", "Sans ligne", 48.8484, 2.3961, []],
  ],
};
let near = R.stopsNear(dump, 48.8483, 2.3959, 500);
assert.deepEqual(near.map((x) => x.id), ["idfmap:nation", "idfmap:bus1"]); // la grande station d'abord, même plus loin
assert.deepEqual(near[0].modes, ["metro", "rer", "bus"]); // rangés comme le serveur (métro, RER, train, tram, bus)
assert.deepEqual(near[0].lines[0], { id: "line:M1", code: "1", color: "#FFBE00", text_color: "#000000", mode: "metro" });
assert.ok(near[0].distance_m > 250 && near[0].distance_m < 320);
assert.equal(R.stopsNear(dump, 48.8483, 2.3959, 5000).length, 3); // rayon plafonné à 3 km, comme le serveur
assert.equal(R.stopsNear(dump, 48.8483, 2.3959, 10).length, 1); // et 150 m au moins
const many = { ...dump, st: Array.from({ length: 400 }, (_, i) => [`s${i}`, `Arrêt ${i}`, 48.8483 + i * 1e-6, 2.3959, [1]]) };
assert.equal(R.stopsNear(many, 48.8483, 2.3959, 800).length, 150);
// quel fichier sert pour un point : la zone de son premier réseau
assert.equal(R.stopsCovers(dump.nets[0].bbox, 48.85, 2.38), true);
assert.equal(R.stopsCovers(dump.nets[0].bbox, 45.76, 4.83), false); // Lyon
assert.equal(R.stopsCovers(null, 48.85, 2.38), false);
const e1 = { u: "a", k: "idf", b: [2.0, 48.5, 2.8, 49.2], t: 1 };
const e2 = { u: "b", k: "lyon", b: [4.6, 45.5, 5.1, 46.0], t: 2 };
assert.equal(R.stopsFind([e1, e2], 45.76, 4.83).u, "b");
assert.equal(R.stopsFind([e1, e2], 43.3, 5.37), null); // Marseille : pas encore de fichier
// l'index garde 4 fichiers au plus ; un fichier des mêmes réseaux remplace l'ancien
let ix = R.stopsIndexAdd([e1, e2], { u: "c", k: "idf", b: e1.b, t: 3 });
assert.deepEqual(ix.ix.map((x) => x.u), ["c", "b"]);
assert.deepEqual(ix.drop, ["a"]);
ix = R.stopsIndexAdd([1, 2, 3, 4].map((i) => ({ u: `u${i}`, k: `k${i}`, t: i })), { u: "n", k: "kn", t: 9 });
assert.equal(ix.ix.length, R.STOPS_KEEP);
assert.deepEqual(ix.drop, ["u4"]);
assert.equal(R.stopsStale({ t: 0 }, 8 * 86400000), true);
assert.equal(R.stopsStale({ t: 0 }, 6 * 86400000), false);
assert.equal(R.stopsUrl("https://x/api", 48.84831, 2.39591), "https://x/api/map/stops/region?lat=48.85&lon=2.40&split=1");

// ---- Relecture : le code de l'écran tiré une seule fois au premier lancement, même avec des appels simultanés
{
  let stored = "";
  let draws = 0;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const load = singleFlight(async () => {
    await wait(5); // lecture du stockage
    if (!stored) {
      draws++;
      const id = `CODE${draws}`;
      await wait(5); // écriture
      stored = id;
    }
    return stored;
  });
  const ids = await Promise.all([load(), load(), load(), load(), load()]);
  assert.equal(draws, 1);
  assert.deepEqual(new Set(ids), new Set(["CODE1"]));
  assert.equal(await load(), "CODE1"); // plus tard : relu, pas retiré
  assert.equal(draws, 1);
  // une erreur ne bloque pas l'essai suivant
  let n = 0;
  const flaky = singleFlight(async () => { n++; if (n === 1) throw new Error("x"); return "ok"; });
  await assert.rejects(flaky());
  assert.equal(await flaky(), "ok");
}

// ---- Relecture : « demain » est le jour suivant du calendrier, même la veille du passage à l'heure d'été
{
  const eve = new Date(2026, 2, 28, 23, 30); // samedi 28 mars 2026, 23:30 (heure d'été le 29 à 2:00, à Paris)
  assert.equal(tomorrow(eve).getDate(), 29);
  assert.equal(addDays(eve, 1).getHours(), 23);
  assert.equal(addDays(new Date(2026, 9, 24, 23, 30), 1).getDate(), 25); // veille du retour à l'heure d'hiver
  assert.equal(addDays(new Date(2026, 11, 31, 12), 1).getFullYear(), 2027);
}

// ---- Point 7 : hors ligne, les minutes recomptées dans le téléphone (même calcul que le serveur et l'objet)
{
  // 80 cas calculés par le serveur lui-même (backend/transit.py), dont le passage à l'heure d'été et trois fuseaux
  const ref = JSON.parse(fs.readFileSync(new URL("./fixtures/recount_server.json", import.meta.url), "utf8"));
  for (const c of ref.cases) {
    const r = recountEntry(c.entry, c.now, c.off, 4);
    const got = { state: r.state, minutes: r.minutes, time: r.time, leave: r.leave, following: r.following, skipped: r.skipped };
    const e = { ...c.expect, ...(c.expect.state === "no_service" ? { skipped: null } : {}) };
    assert.deepEqual(got, e, `cas ${c.now}`);
  }
  assert.equal(hhmmAt(0, 3600), "1:00");
  assert.equal(hhmmAt(8 * 3600 + 5 * 60, 0), "8:05");
  const T0 = 1_800_000_000; // 15 janvier 2027, 9:00 à Paris (UTC+1)
  const entry = { id: "main", state: "ok", minutes: 6, time: "9:06", leave: 1, following: ["9:12", "9:20"], epochs: [T0 + 360, T0 + 720, T0 + 1200, T0 + 1800], walk: 5, use_walk: true };
  // 7 min plus tard : le 9:06 est passé ; avec 5 min de marche, le 9:12 (5 min) est encore attrapable
  let r = recountEntry(entry, T0 + 420, 3600);
  assert.deepEqual([r.minutes, r.time, r.leave, r.following, r.skipped], [5, "9:12", 0, ["9:20", "9:30"], null]);
  // tout est passé : plus de minute, jamais un chiffre faux
  r = recountEntry(entry, T0 + 3600, 3600);
  assert.deepEqual([r.state, r.minutes, r.following], ["no_service", null, []]);
  // sans heures de passage (ancien serveur, démo) : rien ne change
  assert.equal(recountEntry({ state: "ok", minutes: 4 }, T0, 0).minutes, 4);
  // l'écran entier : départ principal, « Partir dans », « Puis », cases et heure
  const view = {
    clock: { epoch: T0, utc_offset: 3600, time: "9:00" },
    transit: [entry, { id: "x1", state: "ok", minutes: 3, time: "9:03", leave: null, following: ["9:10"], epochs: [T0 + 180, T0 + 600], walk: 0, use_walk: false }],
    next_minutes: 6, next_time: "9:06", leave_in_minutes: 1, following: ["9:12", "9:20"], following_all: ["9:12", "9:20", "9:30"], departures_count: 2,
    widgets: [
      { type: "next", data: { ...entry, stop: "main" } },
      { type: "leave", data: { minutes: 1 } },
      { type: "following", data: { times: ["9:10"], stop: "x1" } },
      { type: "transit", data: { entries: [entry] } },
      { type: "weather", data: { t: 12 } },
    ],
  };
  const v2 = recountView(view, T0 + 420);
  assert.deepEqual([v2.next_minutes, v2.next_time, v2.leave_in_minutes, v2.following, v2.following_all], [5, "9:12", 0, ["9:20", "9:30"], ["9:20", "9:30"]]);
  assert.deepEqual([v2.clock.epoch, v2.clock.time], [T0 + 420, "9:07"]);
  assert.equal(v2.transit[1].minutes, 3); // 9:10 dans 3 min (le 9:03 est passé)
  assert.equal(v2.widgets[0].data.minutes, 5);
  assert.equal(v2.widgets[1].data.minutes, 0);
  assert.deepEqual(v2.widgets[2].data.times, []); // plus aucun passage connu après le 9:10
  assert.equal(v2.widgets[3].data.entries[0].minutes, 5);
  assert.equal(v2.widgets[4], view.widgets[4]); // les autres cases ne bougent pas
  assert.equal(view.next_minutes, 6); // l'original n'est pas modifié
  const noClock = { ...view, clock: null };
  assert.equal(recountView(noClock, T0), noClock); // sans heure du serveur : rendu tel quel
}

console.log("Bugs V10 : tous les tests passent");

// ---- V11 suite, point 9 : « Créer » un widget ne prend plus une ligne au hasard (le 12 à Abbesses pour « RER A Cergy »)
{
  const { describeWidget, parseLineQuery } = await import("../src/describe.ts");
  const ctx = { places: [{ id: "p1", name: "Maison", icon: "house", address: { lat: 48.88, lon: 2.34 } }], extras: [], main: { station: { name: "Abbesses" }, line: { code: "12", mode: "metro", color: "#007852" }, place_id: "p1" }, cities: [] };
  const w = async (ph) => describeWidget(ph, ctx);
  let u = await w("RER A Cergy");
  assert.deepEqual(u.parts, []);
  assert.deepEqual(u.ask, ["rer a cergy"]);
  assert.deepEqual(parseLineQuery(u.ask[0]), { code: "A", mode: "rer", place: "cergy", dir: false });
  u = await w("12 Abbesses le matin");
  assert.equal(u.parts[0].kind, "transit");
  assert.equal(u.parts[0].station, "Abbesses");
  assert.deepEqual(u.parts[0].hours, [5, 12]);
  u = await w("bus 95 vers Montparnasse");
  assert.deepEqual(u.parts, []);
  assert.deepEqual(parseLineQuery(u.ask[0]), { code: "95", mode: "bus", place: "montparnasse", dir: true });
  u = await w("météo et ma ligne en grand");
  assert.deepEqual(u.parts.map((p) => p.kind), ["weather", "transit"]);
  assert.deepEqual(u.ask, []);
  assert.equal(u.big, true);
  u = await w("le 4 à Châtelet");
  assert.deepEqual(u.parts, []);
  assert.deepEqual(u.ask, ["4 chatelet"]);
  console.log("point 9 (widget Créer) : ok");
}

// ---- V11 suite n°2, points 2 à 4 : la grille des raccourcis (HyperOS)
{
  const G = await import("../src/tileGrid.ts");
  const P = G.PHONE_GRID, S = G.SCREEN_GRID;
  const sz = (m) => (k) => m[k] ?? 0;
  // 4 petits d'origine : une rangée
  let r = G.pack(["timetables", "leave", "alerts", "map"], sz({}), P);
  assert.deepEqual(r.placed.map((p) => [p.k, p.c, p.r]), [["timetables", 0, 0], ["leave", 1, 0], ["alerts", 2, 0], ["map", 3, 0]]);
  assert.equal(r.rows, 1);
  assert.equal(G.freeCells(r.placed, P).length, 4); // les 4 « + » de la 2e rangée
  // Me prévenir en large : la Carte passe à la rangée d'après (planche C, image 2)
  r = G.pack(["timetables", "leave", "alerts", "map"], sz({ leave: 1 }), P);
  assert.deepEqual(r.placed.map((p) => [p.k, p.c, p.r]), [["timetables", 0, 0], ["leave", 1, 0], ["alerts", 3, 0], ["map", 0, 1]]);
  // la Carte en grand et 4 petits : 8 places, sans trou (planche D, exemple)
  r = G.pack(["map", "timetables", "leave", "weather", "alerts"], sz({ map: 2 }), P);
  assert.deepEqual(r.placed.map((p) => [p.k, p.c, p.r]), [["map", 0, 0], ["timetables", 2, 0], ["leave", 3, 0], ["weather", 2, 1], ["alerts", 3, 1]]);
  assert.equal(r.overflow.length, 0);
  // 8 sur 8 : agrandir ne tient pas, rien n'est retiré
  const eight = ["timetables", "map", "leave", "alerts", "weather", "lastmetro", "velib", "home"];
  assert.equal(G.fitsWith(eight, sz({}), "leave", 1, P), false);
  assert.equal(G.canAdd(eight, sz({}), 0, P, "walk"), false);
  assert.equal(G.canAdd(["timetables"], sz({}), 2, P, "walk"), true);
  // l'arc du coin : à droite d'une colonne → large ; plus bas → grand ; en arrière → plus petit
  assert.equal(G.sizeFromDrag(0, 80, 0, 74, 84, P), 1);
  assert.equal(G.sizeFromDrag(1, 0, 90, 74, 84, P), 2);
  assert.equal(G.sizeFromDrag(2, 0, -90, 74, 84, P), 1);
  assert.equal(G.sizeFromDrag(1, -80, 0, 74, 84, P), 0);
  assert.equal(G.sizeFromDrag(0, 10, 10, 74, 84, P), 0);
  assert.equal(G.sizeFromDrag(0, 180, 0, 170, 70, S), 1); // Mon écran : large = toute la ligne
  assert.equal(G.sizeFromDrag(0, 180, 200, 170, 70, S), 1); // jamais « grand » sur Mon écran
  // V12.0.3 : la carte « tout le long » (toute la largeur, deux rangées), seulement si le raccourci la permet
  assert.deepEqual(G.spanOf(3, P), { w: 4, h: 2 });
  assert.equal(G.sizeFromDrag(2, 170, 0, 74, 84, P, 3), 3);
  assert.equal(G.sizeFromDrag(2, 170, 0, 74, 84, P), 2);
  assert.equal(G.sizeFromDrag(3, -170, 0, 74, 84, P, 3), 2);
  // V13 (09/12) : avec une marge — au bord d'une case, un tremblement du doigt ne change plus la taille
  assert.equal(G.sizeFromDragH(0, 0, 40, 0, 74, 84, P), 0); // à peine plus de la moitié : on reste petit
  assert.equal(G.sizeFromDragH(0, 0, 52, 0, 74, 84, P), 1); // bien passé : large
  assert.equal(G.sizeFromDragH(0, 1, 34, 0, 74, 84, P), 1); // revenu un peu en deçà : on reste large
  assert.equal(G.sizeFromDragH(0, 1, 20, 0, 74, 84, P), 0); // bien revenu : petit
  assert.equal(G.sizeFromDragH(1, 1, 0, 56, 74, 84, P), 2); // vers le bas : grand
  assert.equal(G.sizeFromDragH(2, 2, 0, -50, 74, 84, P), 2);
  assert.equal(G.sizeFromDragH(2, 2, 0, -60, 74, 84, P), 1);
  assert.equal(G.sizeFromDragH(0, 0, 180, 180, 170, 70, S), 1); // jamais « grand » sur Mon écran
  // V14 (vidéo du 20/12, 19 h 58) : le geste rejoué, avec la grille des tailles du moment (comme TileGrid). Avant : Moyen,
  // puis Large au même endroit (la grille rétrécie faisait lire « Très grand » comme 4 × 2), puis Très grand en revenant.
  {
    const KK = ["timetables", "map", "weather", "traffic", "home"];
    let cur = 4;
    const seen = [];
    for (let i = 0; i <= 20; i++) {
      const g = G.phoneGridFor(KK.map((x) => (x === "timetables" ? cur : 0)));
      const n = G.sizeFromDragH(4, cur, (-107 * i) / 20, (-67 * i) / 20, 86, 84, g, 4);
      if (n !== cur) seen.push(n);
      cur = n;
    }
    assert.deepEqual(seen, [2], "Très grand → Moyen, et rien d'autre, sur le geste de la vidéo");
  }
  // V14 (vidéo du 20/12, 18 h 45) : réduire « Très grand » ne tombe plus à Moyen au premier quart du chemin
  assert.equal(G.sizeFromDragH(4, 4, -80, -24, 86, 84, G.phoneGridFor([4]), 4), 4);
  assert.equal(G.sizeFromDragH(4, 4, -160, -48, 86, 84, G.phoneGridFor([4]), 4), 2);
  assert.equal(G.sizeFromDragH(3, 3, -80, 0, 86, 84, G.phoneGridFor([3]), 4), 3);
  assert.equal(G.sizeFromDragH(3, 3, -110, 0, 86, 84, G.phoneGridFor([3]), 4), 2);
  assert.equal(G.sizeFromDragH(2, 2, 110, 0, 86, 84, G.phoneGridFor([2]), 4), 3); // et pour agrandir, pareil
  assert.equal(G.sizeFromDragH(2, 2, 80, 0, 86, 84, G.phoneGridFor([2]), 4), 2);
  assert.equal(G.pack(["map", "leave"], (k) => (k === "map" ? 3 : 0), P).overflow.length, 1); // la carte prend les 8 places
  // V14 (HOR-05) : la grille grandit avec ses grandes tuiles ; les autres gardent leurs 8 places
  const PG = G.phoneGridFor;
  assert.deepEqual(PG([0, 0, 1, 2]), { cols: 4, rows: 2, maxSize: 2, full: true, huge: true });
  assert.equal(PG([3, 0]).rows, 4);
  assert.equal(PG([4, 1]).rows, 6);
  assert.deepEqual(G.spanOf(4, PG([4])), { w: 4, h: 4 });
  assert.deepEqual(G.spanOf(4, P), { w: 4, h: 2 }); // sans « huge » : comme « Tout le long »
  // Horaires en Grand (toute la largeur) au-dessus de Carte, Météo et Trafic (maquette A3)
  {
    const sizes = { timetables: 3, alerts: 1 };
    const keys = ["timetables", "map", "weather", "alerts"];
    const g = PG(keys.map((k) => sizes[k] ?? 0));
    r = G.pack(keys, sz(sizes), g);
    assert.deepEqual(r.placed.map((p) => [p.k, p.c, p.r, p.w, p.h]), [["timetables", 0, 0, 4, 2], ["map", 0, 2, 1, 1], ["weather", 1, 2, 1, 1], ["alerts", 2, 2, 2, 1]]);
    assert.equal(r.rows, 3);
  }
  // Très grand (maquette A4) : quatre rangées, les autres dessous ; 8 petits tiennent encore
  {
    const keys = ["timetables", "map", "weather", "alerts", "leave", "home", "velib", "walk", "lastmetro"];
    const sizes = { timetables: 4 };
    r = G.pack(keys, sz(sizes), PG(keys.map((k) => sizes[k] ?? 0)));
    assert.equal(r.overflow.length, 0);
    assert.deepEqual([r.placed[0].w, r.placed[0].h, r.placed[1].r], [4, 4, 4]);
    // passer de Grand à Très grand puis revenir : les voisins restent à leur place (sans trou)
    const pos3 = G.posOf(G.place(keys.slice(0, 4), sz({ timetables: 3 }), PG([3]), {}).placed);
    const p4 = G.resizeAt(keys.slice(0, 4), sz({ timetables: 3 }), PG([4]), pos3, "timetables", 4);
    assert.ok(p4);
    assert.deepEqual(p4.map, { c: 0, r: 4 });
    const p3 = G.resizeAt(keys.slice(0, 4), sz({ timetables: 4 }), PG([3]), p4, "timetables", 3);
    assert.ok(p3);
    assert.equal(G.place(keys.slice(0, 4), sz({ timetables: 3 }), PG([3]), p3).overflow.length, 0);
  }
  // tirer l'arc vers le bas, toute la largeur : Très grand, seulement pour un raccourci qui le permet
  assert.equal(G.sizeFromDrag(3, 0, 200, 74, 84, PG([3]), 4), 4);
  assert.equal(G.sizeFromDrag(3, 0, 200, 74, 84, PG([3]), 3), 3);
  assert.equal(G.sizeFromDragH(4, 4, 0, 0, 74, 84, PG([4]), 4), 4); // Très grand tenu sans bouger : il reste Très grand
  assert.equal(G.sizeFromDragH(4, 4, 0, -180, 74, 84, PG([4]), 4), 3);
  // glisser : Me prévenir tenu sur la place de Trafic → Trafic recule (planche B)
  assert.deepEqual(G.moveOver(["timetables", "leave", "alerts", "map"], sz({}), "leave", { c: 2, r: 0 }, P), ["timetables", "alerts", "leave", "map"]);
  assert.deepEqual(G.moveOver(["timetables", "leave", "alerts", "map"], sz({}), "leave", { c: 3, r: 0 }, P), ["timetables", "alerts", "map", "leave"]);
  assert.deepEqual(G.moveOver(["timetables", "alerts", "map", "leave"], sz({}), "leave", { c: 0, r: 0 }, P), ["leave", "timetables", "alerts", "map"]);
  assert.equal(G.moveOver(["timetables", "leave"], sz({}), "leave", { c: 1, r: 0 }, P), null); // sur sa propre place
  // une place vide de la 2e rangée : il va au bout
  assert.deepEqual(G.moveOver(["timetables", "leave", "alerts"], sz({}), "leave", { c: 0, r: 1 }, P), ["timetables", "alerts", "leave"]);
  // Mon écran : 4 petits sur deux rangées, Message en large prend toute la ligne
  r = G.pack(["message", "drawing", "alarm", "dark"], sz({ message: 1 }), S);
  assert.deepEqual(r.placed.map((p) => [p.k, p.c, p.r, p.w]), [["message", 0, 0, 2], ["drawing", 0, 1, 1], ["alarm", 1, 1, 1], ["dark", 0, 2, 1]]);
  assert.equal(G.used(["message", "drawing"], sz({ message: 1 }), S), 3);
  // V13 (point 11) : chaque raccourci garde la place où on l'a posé, cases vides comprises
  {
    const four = ["timetables", "leave", "alerts", "map"];
    // un grand (2 × 2) seul peut aller au centre : colonnes 1 et 2
    let q = G.moveTo(["map"], sz({ map: 2 }), P, undefined, "map", { c: 1, r: 0 });
    assert.deepEqual(q, { map: { c: 1, r: 0 } });
    assert.deepEqual(G.place(["map"], sz({ map: 2 }), P, q).placed.map((p) => [p.k, p.c, p.r]), [["map", 1, 0]]);
    // un petit posé à droite laisse des cases vides avant lui ; les autres ne bougent pas
    q = G.moveTo(four, sz({}), P, undefined, "leave", { c: 2, r: 1 });
    assert.deepEqual(G.place(four, sz({}), P, q).placed.map((p) => [p.k, p.c, p.r]), [["timetables", 0, 0], ["leave", 2, 1], ["alerts", 2, 0], ["map", 3, 0]]);
    // posé sur un autre : celui-ci prend la place laissée (échange)
    q = G.moveTo(four, sz({}), P, undefined, "timetables", { c: 3, r: 0 });
    assert.deepEqual(G.place(four, sz({}), P, q).placed.map((p) => [p.k, p.c, p.r]), [["timetables", 3, 0], ["leave", 1, 0], ["alerts", 2, 0], ["map", 0, 0]]);
    // trop près du bord : la tuile reste entière dans la grille
    q = G.moveTo(["map"], sz({ map: 2 }), P, undefined, "map", { c: 3, r: 1 });
    assert.deepEqual(q, { map: { c: 2, r: 0 } });
    // un nouveau raccourci va à la première place libre, sans déplacer les autres
    const pl = G.place(["map", "walk"], sz({ map: 2 }), P, { map: { c: 1, r: 0 } }).placed.map((p) => [p.k, p.c, p.r]);
    assert.deepEqual(pl, [["map", 1, 0], ["walk", 0, 0]]);
    // agrandir : seulement s'il y a la place autour
    assert.equal(G.fitsAt(["map", "walk"], sz({}), "map", 2, P, { map: { c: 1, r: 0 }, walk: { c: 0, r: 0 } }), true);
    assert.equal(G.canAddAt(["map"], sz({ map: 2 }), 2, P, "walk", { map: { c: 1, r: 0 } }), false); // pas de 2e grand avec le 1er au centre
    assert.equal(G.canAddAt(["map"], sz({ map: 2 }), 0, P, "walk", { map: { c: 1, r: 0 } }), true);
    // sans places posées : comme avant
    assert.deepEqual(G.place(four, sz({}), P).placed, G.pack(four, sz({}), P).placed);
    // V13 (bug du 09/12) : après avoir bougé les raccourcis, agrandir la Carte (au 2e rang de la liste de dessus, à la
    // 2e colonne) la gardait pas en place : elle sautait en bas. Elle reste ; c'est le voisin recouvert qui se pousse.
    {
      const moved = { timetables: { c: 0, r: 0 }, map: { c: 1, r: 0 }, alerts: { c: 2, r: 0 }, leave: { c: 3, r: 0 } };
      let n = G.resizeAt(four, sz({}), P, moved, "map", 1);
      assert.deepEqual(n.map, { c: 1, r: 0 });
      const after = G.place(four, sz({ map: 1 }), P, n).placed.map((p) => [p.k, p.c, p.r]);
      assert.deepEqual(after.find((x) => x[0] === "map"), ["map", 1, 0]);
      // V14 (20/12) : le recouvert et ceux qui le suivent se rangent à la suite, dans l'ordre où on les voit
      assert.deepEqual(after.find((x) => x[0] === "alerts"), ["alerts", 3, 0]);
      assert.deepEqual(after.find((x) => x[0] === "leave"), ["leave", 0, 1]);
      // V14 (vidéo de Malo du 20/12, 18 h 11) : Horaires Moyen en haut à gauche, puis Grand, Très grand, Petit, Moyen :
      // elle reste en haut à gauche à chaque fois, aucun trou au milieu, et les autres gardent leur ordre
      {
        const K5 = ["map", "weather", "traffic", "home", "timetables"];
        let ps = { timetables: { c: 0, r: 0 }, map: { c: 2, r: 0 }, weather: { c: 3, r: 0 }, traffic: { c: 2, r: 1 }, home: { c: 3, r: 1 } };
        let cur = 2;
        for (const nn of [3, 4, 0, 2, 4, 1, 3, 0]) {
          const now = (x) => (x === "timetables" ? nn : 0);
          const gg = G.phoneGridFor(K5.map(now));
          ps = G.resizeAt(K5, (x) => (x === "timetables" ? cur : 0), gg, ps, "timetables", nn);
          assert.ok(ps, `taille ${nn}`);
          cur = nn;
          const pl = G.place(K5, now, gg, ps).placed;
          assert.deepEqual(ps.timetables, { c: 0, r: 0 }, `Horaires reste en haut à gauche (taille ${nn})`);
          const seen = [...pl].sort((a, b) => a.r - b.r || a.c - b.c).map((x) => x.k).filter((x) => x !== "timetables");
          assert.deepEqual(seen, ["map", "weather", "traffic", "home"], `ordre gardé (taille ${nn})`);
          const bottom = pl.reduce((m, x) => Math.max(m, x.r + x.h), 0);
          const holes = G.freeCells(pl, gg, bottom).filter((f) => f.r < bottom - 1);
          assert.equal(holes.filter((f) => pl.some((x) => x.r > f.r || (x.r === f.r && x.c > f.c))).length, 0, `pas de trou avant une tuile (taille ${nn})`);
        }
      }
      // en grand (2 × 2) : toujours en place, les autres en dessous / à côté
      n = G.resizeAt(four, sz({}), P, moved, "map", 2);
      assert.deepEqual(n.map, { c: 1, r: 0 });
      // au bord droit : poussé vers l'intérieur, entier
      n = G.resizeAt(four, sz({}), P, moved, "leave", 1);
      assert.deepEqual(n.leave, { c: 2, r: 0 });
      // trop grand pour la place qui reste : refusé, rien ne bouge
      assert.equal(G.resizeAt(["a", "b", "c", "d", "e", "f", "g"], sz({}), P, undefined, "a", 2), null);
    }
  }
  console.log("raccourcis HyperOS (grille) : ok");
}

// V11 (page Transport) : glisser une ligne d'un groupe à l'autre change le nombre de lignes sur l'écran
{
  const { afterDrag, movedId } = await import("../src/transportRules.ts");
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m} : ${a} au lieu de ${b}`); };
  eq(movedId(["A", "B", "C", "D"], ["B", "C", "A", "D"]), "A", "ligne glissée");
  eq(afterDrag(["A", "B", "C", "D"], ["A", "D", "B", "C"], 2, 4), 3, "montée de la réserve");
  eq(afterDrag(["A", "B", "C", "D"], ["B", "C", "A", "D"], 2, 4), 1, "descendue dans la réserve");
  eq(afterDrag(["A", "B", "C", "D", "E"], ["E", "A", "B", "C", "D"], 4, 4), 4, "écran plein : le nombre reste");
  eq(afterDrag(["A", "B", "C", "D"], ["B", "A", "C", "D"], 2, 4), 2, "rangée dans son groupe");
  eq(afterDrag(["A", "B", "C", "D"], ["A", "B", "D", "C"], 2, 4), 2, "rangée dans la réserve");
  console.log("page Transport (Sur l’écran / En réserve) : ok");
}

// ---- V14 (MAP-06) : une attente de position jamais sans fin
{
  const { within } = await import("../src/timebox.ts");
  const never = new Promise(() => {});
  const t0 = Date.now();
  assert.equal(await within(never, 60), null);                  // le GPS ne répond pas : null après le délai
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(await within(Promise.resolve(7), 60), 7);        // une réponse à temps passe
  assert.equal(await within(Promise.reject(new Error("x")), 60), null); // une erreur ne remonte pas
  console.log("MAP-06 : attente bornée ok");
}

// ---- V14 (STAB-01) : les erreurs comptées par endroit, envoyées une seule fois
{
  const { bumpQuiet, quietToSend, quietMarkSent, quietMsg, QUIET_MAX } = await import("../src/quietLog.ts");
  let l = [];
  l = bumpQuiet(l, "api:12", quietMsg(new TypeError("Network request failed")), 1);
  l = bumpQuiet(l, "api:12", "Network request failed", 2);
  l = bumpQuiet(l, "carte:40", "Abort", 3);
  assert.equal(l.length, 2);
  assert.equal(l.find((x) => x.where === "api:12").n, 2);
  assert.equal(quietMsg(new TypeError("x")), "TypeError: x");
  let out = quietToSend(l);
  assert.deepEqual(out.map((x) => [x.where, x.count]).sort(), [["api:12", 2], ["carte:40", 1]]);
  l = quietMarkSent(l, out);
  assert.equal(quietToSend(l).length, 0);                   // rien n'est renvoyé deux fois
  l = bumpQuiet(l, "api:12", "encore", 4);
  assert.deepEqual(quietToSend(l).map((x) => [x.where, x.count]), [["api:12", 1]]); // seulement la nouvelle
  for (let i = 0; i < 100; i++) l = bumpQuiet(l, `x:${i}`, "m", 10 + i);
  assert.equal(l.length, QUIET_MAX);
  console.log("STAB-01 : erreurs comptées ok");
}

// ---- V14 (PERF-01) : les trois mesures gardées (20 au plus), médiane, images par seconde
{
  const { pushPerf, median, fpsOf, PERF_KEEP } = await import("../src/perfLog.ts");
  let l = {};
  for (let i = 1; i <= 25; i++) l = pushPerf(l, "home", i * 100);
  assert.equal(l.home.length, PERF_KEEP);
  assert.equal(l.home[0], 600);                    // les plus anciennes partent
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(pushPerf(l, "map", NaN), l);        // une mesure absurde n'entre pas
  assert.equal(fpsOf(60, 1000), 60);
  assert.equal(fpsOf(10, 200), null);              // trop court pour dire quelque chose
  console.log("PERF-01 : mesures ok");
}

// ---- V14 (TRAIN-02) : les RER, Transilien, TER et grandes lignes séparés dans la fiche d'une gare
{
  const { trainGroup, lineRank } = await import("../src/trainGroup.ts");
  assert.equal(trainGroup({ mode: "rer", code: "A", id: "line:IDFM:C01742" }), "rer");
  assert.equal(trainGroup({ mode: "train", code: "L", id: "line:IDFM:C01740" }), "transilien");
  assert.equal(trainGroup({ mode: "train", code: "C30", name: "Saint-Étienne - Roanne", id: "gtfs:fr81f6adfdf7:x" }), "ter");
  assert.equal(trainGroup({ mode: "train", code: "001G", name: "Lille - Alpes TGV", id: "gtfs:fr81f6adfdf7:y" }), "gl");
  assert.equal(trainGroup({ mode: "train", code: "433H", name: "Paris - La Rochelle" }), "gl");
  assert.equal(trainGroup({ mode: "metro", code: "6" }), null);
  const order = [{ mode: "bus", code: "80" }, { mode: "train", code: "433H" }, { mode: "train", code: "C1" }, { mode: "rer", code: "C" }, { mode: "metro", code: "6" }]
    .sort((a, b) => lineRank(a) - lineRank(b)).map((l) => l.code);
  assert.deepEqual(order, ["6", "C", "C1", "433H", "80"]);
  console.log("TRAIN-02 : sortes de trains ok");
}
