// V14, point 1 — le classement de la liste de recherche (src/placeRank.ts), sans réseau.
//   node --experimental-strip-types scripts/test-recherche.mjs
import assert from "node:assert/strict";
import { fold, matchLevel, mergeHits } from "../src/placeRank.ts";

const PARIS = { lat: 48.8566, lon: 2.3522 };
const st = (id, name, lat = 48.88, lon = 2.34) => ({ id, name, city: "Paris", lat, lon, network: "idf", network_label: "IDF", modes: ["metro"], lines: [], distance_m: null });
const pl = (id, label, cat = undefined, lat = 48.8867, lon = 2.343) => ({ id, label, street: label, city: "75018 Paris", lat, lon, kind: "place", cat });
const mine = [
  { id: "home", name: "Maison", sub: "12 rue des Abbesses", icon: "house", lat: 48.884, lon: 2.338 },
  { id: "work", name: "Travail", sub: "Gare de Lyon", icon: "briefcase", lat: 48.844, lon: 2.374 },
  { id: "r1", name: "Sacré-Cœur", sub: "Montmartre", recent: true, lat: 48.8867, lon: 2.343 },
];

// les accents, les majuscules et « œ » sont confondus
assert.equal(fold("Sacré-Cœur"), "sacre coeur");
assert.equal(matchLevel("sacre coeur", "Basilique du Sacré-Cœur"), 2);
assert.equal(matchLevel("carrefour abbesses", "Abbesses"), 0);
assert.equal(matchLevel("abb", "Abbesses"), 2);

// 1. vos lieux dès la première lettre, avant tout le reste
let h = mergeHits("Mai", mine, [st("s1", "Maison Blanche")], [], PARIS);
assert.equal(h[0].type, "mine");
assert.equal(h[0].mine.name, "Maison");
assert.equal(h[1].type, "station");
// un lieu se trouve aussi par son adresse (« abbesses » → Maison)
h = mergeHits("abbesses", mine, [st("s2", "Abbesses")], [], PARIS);
assert.equal(h[0].mine?.id, "home");
assert.equal(h[1].st?.name, "Abbesses");

// 2. les stations avant les lieux…
h = mergeHits("pigalle", [], [st("s3", "Pigalle")], [pl("p1", "Place Pigalle")], PARIS);
assert.deepEqual(h.map((x) => x.type), ["station", "place"]);
// …sauf une station qui ne correspond pas à tous les mots tapés
h = mergeHits("carrefour abbesses", [], [st("s2", "Abbesses")], [pl("p2", "Carrefour City Abbesses", "shop")], PARIS);
assert.deepEqual(h.map((x) => x.type), ["place", "station"]);

// 3. une gare d'OpenStreetMap qui porte le nom d'une station de la liste n'apparaît qu'une fois
h = mergeHits("gare de lyon", [], [st("s4", "Gare de Lyon")], [pl("p3", "Gare de Lyon", "station"), pl("p4", "Rue de Lyon")], PARIS);
assert.equal(h.filter((x) => x.type === "place" && x.p.cat === "station").length, 0);
assert.equal(h.length, 2);

// un récent déjà affiché n'est pas répété par le serveur
h = mergeHits("sacre", mine, [], [pl("p5", "Sacré-Cœur", "monument")], PARIS);
assert.equal(h.length, 1);
assert.equal(h[0].type, "mine");

// 4. chaque ligne a sa distance (en mètres, depuis le point de recherche)
h = mergeHits("pigalle", [], [st("s3", "Pigalle", 48.8822, 2.3376)], [], PARIS);
assert.ok(h[0].dist > 2500 && h[0].dist < 3500, `distance ${h[0].dist}`);
h = mergeHits("pigalle", [], [st("s3", "Pigalle")], [], null);
assert.equal(h[0].dist, null);

// rien tapé de reconnaissable : le classement du serveur est gardé tel quel (fautes de frappe : « tour eifel »)
h = mergeHits("tour eifel", [], [], [pl("p6", "Tour Eiffel", "monument"), pl("p7", "Rue de la Tour")], PARIS);
assert.equal(h[0].p.label, "Tour Eiffel");

// 5. les arrêts de bus seulement quand rien d'autre ne correspond (comme Google Maps et Apple Plans)
const bus = (id, name) => ({ ...st(id, name), modes: ["bus"] });
h = mergeHits("renard", [], [bus("b1", "Renard"), bus("b2", "Renard - Saint-Merri")], [pl("p8", "Rue du Renard")], PARIS);
assert.deepEqual(h.map((x) => x.type), ["place"]);
h = mergeHits("temple", [], [bus("b3", "Temple"), st("s5", "Temple")], [], PARIS);
assert.deepEqual(h.map((x) => x.st.id), ["s5"]);
h = mergeHits("lycee", [], [bus("b4", "Lycée Masséna")], [pl("p9", "Boulangerie du centre")], PARIS);
assert.deepEqual(h.map((x) => x.type), ["station", "place"]);

console.log("test-recherche : OK");
