// 10.0 (Labo) — tests des calculs purs du Labo, sans dépendance : « Trajet en direct » (src/liveStep.ts) et
// « Affluence estimée » (src/crowding.ts).
//   node --experimental-strip-types scripts/test-labo.mjs
import assert from "node:assert/strict";
import { crowding } from "../src/crowding.ts";
import { liveStep } from "../src/liveStep.ts";

const T0 = 1_794_000_000;
const trip = {
  to: "Travail",
  dep_ts: T0,
  arr_ts: T0 + 26 * 60,
  legs: [
    { code: "12", from: "Abbesses", to: "Pasteur", direction: "Mairie d'Issy", dep_ts: T0 + 240, arr_ts: T0 + 960, car: "Montez au milieu",
      stops: [{ name: "Pigalle", ts: T0 + 330 }, { name: "Saint-Georges", ts: T0 + 420 }, { name: "Notre-Dame-de-Lorette", ts: T0 + 500 }, { name: "Pasteur", ts: T0 + 960 }] },
    { code: "6", from: "Pasteur", to: "Bir-Hakeim", direction: "Charles de Gaulle – Étoile", dep_ts: T0 + 1020, arr_ts: T0 + 1380, stops: [] },
  ],
};

let s = liveStep(trip, T0 - 130);
assert.equal(s.key, "before");
assert.equal(s.title, "Partez dans 3 min");
assert.ok(s.body.startsWith("12 → Mairie d'Issy · Abbesses"));

s = liveStep(trip, T0 + 60);
assert.equal(s.key, "to-platform");
assert.equal(s.body, "Départ dans 3 min · Montez au milieu");

s = liveStep(trip, T0 + 300);
assert.equal(s.key, "ride-0-4");
assert.equal(s.title, "Descendez dans 4 arrêts");
assert.equal(s.alert, false);

s = liveStep(trip, T0 + 450);
assert.equal(s.title, "Descendez dans 2 arrêts");
assert.equal(s.alert, true);

s = liveStep(trip, T0 + 600);
assert.equal(s.title, "Descendez au prochain arrêt : Pasteur");

s = liveStep(trip, T0 + 980);
assert.equal(s.key, "change-0");
assert.equal(s.title, "Changement à Pasteur");
assert.ok(s.body.startsWith("6 → Charles de Gaulle – Étoile, départ dans 1 min"));

s = liveStep(trip, T0 + 1100);
assert.equal(s.title, "Descendez à Bir-Hakeim dans 5 min");

s = liveStep(trip, T0 + 1400);
assert.equal(s.key, "last-walk");

s = liveStep(trip, T0 + 26 * 60);
assert.ok(s.done && s.key === "arrived");

// les gabarits passent par la traduction
s = liveStep(trip, T0 + 450, (x) => (x === "Descendez dans {0} arrêts" ? "Get off in {0} stops" : x));
assert.equal(s.title, "Get off in 2 stops");

// ---- affluence estimée (heure locale)
const at = (y, mo, d, h, mi) => Math.floor(new Date(y, mo - 1, d, h, mi).getTime() / 1000);
let c = crowding("metro", at(2026, 11, 26, 8, 15)); // jeudi, pointe du matin
assert.equal(c.level, 3);
assert.equal(c.label, "Très chargé");
assert.equal(c.cars, "Plus calmes : les voitures de tête et de queue");
assert.equal(crowding("metro", at(2026, 11, 26, 9, 45)).level, 2);
assert.equal(crowding("metro", at(2026, 11, 26, 14, 0)).level, 1);
assert.equal(crowding("metro", at(2026, 11, 26, 23, 30)).level, 0);
assert.equal(crowding("bus", at(2026, 11, 26, 8, 15)).level, 2); // le bus, un cran plus bas, sans voitures
assert.equal(crowding("bus", at(2026, 11, 26, 8, 15)).cars, null);
assert.equal(crowding("metro", at(2026, 11, 28, 16, 0)).level, 2); // samedi après-midi
assert.equal(crowding("metro", at(2026, 11, 29, 9, 0)).level, 0); // dimanche matin
assert.equal(crowding("metro", at(2026, 11, 26, 8, 15), true).level, 0); // jour férié
console.log("test-labo : ok");
