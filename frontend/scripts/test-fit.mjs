// V14 (UX-09) : les textes des tuiles ne sont jamais coupés au milieu d'un mot. node --experimental-strip-types scripts/test-fit.mjs
import assert from "node:assert";
import { fitScale, fitText, textWidth } from "../src/fitText.ts";

const SIZE = 15 * 0.8; // la plus petite taille permise avant de raccourcir
const TILE = (360 - 32 - 10) / 2 - 13 - 10 - 38 - 11; // une petite tuile sur un téléphone de 360 points
const texts = ["Maman", "Dans 9 jours", "Aujourd’hui", "7:30 · demain", "Encore 42 min", "Conflans-Sainte-Honorine", "Mairie d’Issy", "Jean-Christophe", "Anniversaire de mariage de Papi et Mamie", "Château de Vincennes", "Gare de Lyon"];
for (const w of [TILE, 60, 90, 200])
  for (const x of texts) {
    const y = fitText(x, w, SIZE);
    assert(x.startsWith(y) && !y.includes("…"), `${x} → ${y}`);
    assert(y === x || /[\s·-]/.test(x[y.length]), `coupé dans un mot : ${x} → ${y}`);
    assert(y === x || !/( de| la| \d+|·)$/.test(y), `fin bancale : ${x} → ${y}`);
    const k = fitScale(y, w, 15, 0.8); // la taille où il finit vraiment
    assert(textWidth(y, 15 * k) <= w + 0.5, `trop long : ${y} (${w})`);
  }
assert.equal(fitText("Dans 9 jours", TILE, SIZE), "Dans 9 jours");
assert.equal(fitText("Dans 9 jours", 52, SIZE, ["9 jours"]), "9 jours");
assert.equal(fitText("Jean-Christophe", 84, SIZE), "Jean-Christophe");
assert.equal(fitText("7:30 · demain", 45, SIZE), "7:30");
assert.equal(fitText("Encore 42 min", 45, SIZE, ["42 min"]), "42 min");

// STAB-02 : la mémoire de l'accueil sur 2 h, malgré le ménage par à-coups
const { memDrift, pushMem, MEM_KEEP } = await import("../src/perfLog.ts");
let m = [];
for (let i = 0; i < 25; i++) m = pushMem(m, { t: i * 300000, mb: 40 + (i % 4) * 5 });
assert.deepEqual(memDrift(m), { min: 120, from: 40, to: 40 + 0 });
m = [];
for (let i = 0; i < 200; i++) m = pushMem(m, { t: i * 300000, mb: 40 + i });
assert(m.length === MEM_KEEP && memDrift(m).from === 40 && memDrift(m).to > 230);
assert.equal(memDrift(m.slice(0, 3)), null);
assert.equal(pushMem([], { t: 0, mb: NaN }).length, 0);
console.log("test-fit : ok");
