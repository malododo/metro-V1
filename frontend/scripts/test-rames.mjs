// V11 suite (point 15) — les rames en direct, placées sur le tracé (src/map/rames.ts), sans réseau ni carte.
//   node --experimental-strip-types scripts/test-rames.mjs
import assert from "node:assert/strict";
import { lineGeo, placeRame, rameFeatures, rameLength, rameState } from "../src/map/rames.ts";

// la ligne 12 de Pigalle (nord) à Trinité, puis vers l'ouest : un tracé simple
const fc = { type: "FeatureCollection", features: [
  { type: "Feature", properties: { kind: "line", id: "line:IDFM:C01382", code: "12", mode: "metro" },
    geometry: { type: "MultiLineString", coordinates: [[[2.3374, 48.8824], [2.3377, 48.8785], [2.3385, 48.8761], [2.3325, 48.8765]]] } },
] };
const geo = lineGeo(fc);
const T = 1_794_000_000;
const stop = (name, lon, lat, at, dwell = 20) => ({ name, lon, lat, at, dep: at + dwell });
const r = {
  id: "R1", line: "line:IDFM:C01382", code: "12", mode: "metro", color: "#00643C", text_color: "#FFFFFF", dest: "Mairie d'Issy",
  prev: stop("Pigalle", 2.3374, 48.8824, T - 100), next: stop("Saint-Georges", 2.3377, 48.8785, T + 60), after: stop("Notre-Dame-de-Lorette", 2.3385, 48.8761, T + 180),
  delay: 2, calls: [],
};
const p0 = placeRame(r, geo, T - 80); // vient de quitter Pigalle
const p1 = placeRame(r, geo, T + 30); // presque à Saint-Georges
const p2 = placeRame(r, geo, T + 70); // à quai
assert.ok(p0 && p1 && p2);
assert.equal(p0.dir, 1);
assert.ok(p1.head > p0.head, "la rame avance vers le sud");
assert.ok(p2.atStop, "à quai entre l'arrivée et le départ");
const p3 = placeRame(r, geo, T + 140); // repartie vers Notre-Dame-de-Lorette, sans nouvelles du serveur
assert.ok(p3.head > p2.head, "elle repart toute seule");
// sans arrêt d'avant : on remonte depuis le prochain arrêt, dans le sens de celui d'après
const q = placeRame({ ...r, prev: null }, geo, T);
assert.ok(q && q.dir === 1);
// une ligne inconnue : rien
assert.equal(placeRame({ ...r, line: "line:IDFM:C9" }, geo, T), null);
// les voitures : 5 pour le métro, à sa vraie longueur
assert.equal(rameLength("metro"), 5 * 15 + 4 * 1.4);
const { fc: out, centers } = rameFeatures([r], geo, T, { sel: "R1" });
const parts = out.features.map((f) => f.properties.part);
assert.equal(parts.filter((x) => x === "car").length, 5);
assert.ok(parts.includes("rame") && parts.includes("head") && parts.includes("center"));
assert.equal(out.features[0].properties.sel, 1);
assert.ok(centers.R1 && Math.abs(centers.R1.bearing) < 40 || Math.abs(Math.abs(centers.R1.bearing) - 180) < 40);
// en volume : un bloc et une bande de vitres par voiture
const solid = rameFeatures([r], geo, T, { solid: true }).fc.features.map((f) => f.properties.part);
assert.equal(solid.filter((x) => x === "box").length, 5);
assert.equal(solid.filter((x) => x === "win").length, 5);
// une ligne isolée : les autres rames ne sont pas dessinées
assert.equal(rameFeatures([r], geo, T, { line: "line:IDFM:C01371" }).fc.features.length, 0);
assert.deepEqual(rameState(r), { late: true, text: "Retard de 2 min" });
assert.deepEqual(rameState({ ...r, delay: 0 }), { late: false, text: "À l’heure" });
console.log("test-rames : ok");
