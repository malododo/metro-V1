// V10 — chasse aux bugs : tests des calculs purs, sans dépendance.
//   node --experimental-strip-types scripts/test-bugs.mjs
import assert from "node:assert/strict";
import { NET_RULES_JS } from "../src/map/netRules.ts";
import { pinKind } from "../src/pinStatus.ts";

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

// ---- Point 6 : une version partielle du réseau (« loading ») ne remplace jamais une version complète
// (le code exact posé dans la page de la carte)
const { netReplace, netUseStored } = new Function(`${NET_RULES_JS}; return { netReplace, netUseStored };`)();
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

console.log("Bugs V10 : tous les tests passent");
