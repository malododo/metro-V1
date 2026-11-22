// V10 — chasse aux bugs : tests des calculs purs, sans dépendance.
//   node --experimental-strip-types scripts/test-bugs.mjs
import assert from "node:assert/strict";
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

console.log("Bugs V10 : tous les tests passent");
