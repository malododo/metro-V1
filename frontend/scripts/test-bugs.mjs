// V10 — chasse aux bugs : tests des calculs purs, sans dépendance.
//   node --experimental-strip-types scripts/test-bugs.mjs
import assert from "node:assert/strict";
import { CRASH_MAX, makeCrash, pushCrash } from "../src/crashLog.ts";
import { NET_RULES_JS } from "../src/map/netRules.ts";
import { pinKind } from "../src/pinStatus.ts";
import { scrub } from "../src/scrub.ts";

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

console.log("Bugs V10 : tous les tests passent");
