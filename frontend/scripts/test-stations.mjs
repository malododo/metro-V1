// V14 (UX-31) : ce qu'est un point de la carte (M, R, T, train, bus, pôle), l'anneau d'un pôle, et la fiche d'une station
// (blocs, lignes montrées) — node --experimental-strip-types scripts/test-stations.mjs
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
import { existsSync } from "node:fs"; import { fileURLToPath } from "node:url";
export async function resolve(s, c, n) {
  if (s.startsWith("@/")) s = new URL(s.slice(2), ${JSON.stringify(new URL("../", import.meta.url).href)}).href;
  if ((s.startsWith(".") || s.startsWith("file:")) && !/\\.\\w+$/.test(s)) { const u = new URL(s, c.parentURL); if (existsSync(fileURLToPath(u) + ".ts")) return n(u.href + ".ts", c); }
  return n(s, c);
}`));
const K = await import("../src/map/stationKind.ts");
const C = await import("../src/map/cardRows.ts");
let ok = 0;
const t = (name, f) => { f(); ok++; };
const l = (mode, code, color = "#0055C8", id = `line:IDFM:${code}`) => ({ id, code, mode, color, text_color: "#FFFFFF" });
const PIG = [l("metro", "2"), l("metro", "12", "#00643C")];
const GDL = [l("rer", "A", "#E3051C"), l("rer", "D", "#00814F"), l("rer", "R", "#F49FB3"), l("metro", "1", "#FFCD00"), l("metro", "14", "#662483")];
const ORL = [l("tram", "A", "#E2121A", "gtfs:orleans:A"), l("train", "K1", "#BF005F", "gtfs:sncf:K1"), l("train", "P4", "#006600", "gtfs:sncf:P4a"), l("train", "P4", "#006600", "gtfs:sncf:P4b")];
t("les sortes", () => {
  assert.equal(K.stationKind(PIG), "metro");
  assert.equal(K.stationKind([l("bus", "30")]), "bus");
  assert.equal(K.stationKind(GDL), "pole");
  assert.equal(K.stationKind(ORL), "pole");
  assert.equal(K.stationKind([l("rer", "A")]), "rer");
  assert.equal(K.stationKind([l("rer", "C"), l("train", "N")]), "rer"); // RER et Transilien : le même R
  assert.equal(K.stationKind([l("train", "P8", "#006600", "gtfs:sncf:P8")]), "train");
  assert.equal(K.stationKind([l("tram", "T3a")]), "tram");
  assert.equal(K.stationKind([l("metro", "8"), l("tram", "T2")]), "metro");
});
t("l'anneau : métro et RER d'abord, six couleurs au plus, jamais deux fois la même", () => {
  assert.deepEqual(K.ringColors(GDL), ["#FFCD00", "#662483", "#E3051C", "#00814F", "#F49FB3"]);
  assert.deepEqual(K.ringColors(ORL), ["#E2121A", "#BF005F", "#006600"]);
  assert.equal(K.ringColors(Array.from({ length: 9 }, (_, i) => l("metro", String(i), `#00000${i}`))).length, 6);
});
// la carte (expression) et l'appli (calcul) doivent dire la même chose
const ev = (e, p) => {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  if (op === "case") { for (let i = 0; i + 1 < a.length; i += 2) if (ev(a[i], p)) return ev(a[i + 1], p); return ev(a[a.length - 1], p); }
  if (op === "any") return a.some((x) => ev(x, p));
  if (op === "all") return a.every((x) => ev(x, p));
  if (op === "!") return !ev(a[0], p);
  if (op === "in") return ev(a[1], p).includes(a[0]);
  if (op === "coalesce") return a.map((x) => ev(x, p)).find((x) => x != null);
  if (op === "get") return p[a[0]];
  if (op === "==") return ev(a[0], p) === ev(a[1], p);
  throw new Error(op);
};
const feat = (ls, i = 0) => ({ type: "Feature", geometry: { type: "Point", coordinates: [i, 48] }, properties: { kind: "st", hub: ls.length > 1 ? 1 : 0, heavy: [...new Set(ls.map((x) => x.mode))].filter((m) => m !== "bus").join(","), lines: JSON.stringify(ls) } });
const ALL = [PIG, GDL, ORL, [l("rer", "A")], [l("rer", "C"), l("train", "N")], [l("train", "P8", "#006600", "gtfs:x:P8")], [l("tram", "T1")], [l("metro", "8"), l("tram", "T2")], [l("rer", "E"), l("tram", "T4")]];
t("la carte et l'appli d'accord", () => ALL.forEach((ls) => assert.equal(ev(K.ICON_EXPR, feat(ls).properties), "qh-i-" + K.stationKind(ls))));
t("la page web donne les mêmes anneaux", () => {
  const js = /POLES_JS = `([\s\S]*?)`;/.exec(readFileSync(new URL("../src/map/iconArt.ts", import.meta.url), "utf8"))[1];
  const qhPoles = new Function(js + ";return qhPoles")();
  const fs = ALL.map(feat), ex = [{ lat: 1, lon: 2, ring: ["#111111"] }, { lat: 1, lon: 2 }];
  assert.deepEqual(qhPoles(fs, ex), K.poleFeatures(fs, ex));
  assert.equal(K.poleFeatures(fs, ex).length, 4);
});
// ---------------------------------------------------------------- la fiche (F6, G2)
const rows = (ls) => ls.flatMap((x) => [{ line: x, destination: x.code + "a", minutes: [1, 2] }, { line: x, destination: x.code + "b", minutes: [3] }]);
t("station de métro : trois départs, puis tous", () => {
  const n = C.cardBlocks(rows(PIG), false), b = C.cardBlocks(rows(PIG), true);
  assert.deepEqual(n.blocks.map((x) => [x.family, x.rows.length]), [["metro", 3]]);
  assert.equal(n.more, true);
  assert.equal(b.blocks[0].rows.length, 4);
  assert.equal(b.more, false);
});
t("gare d'Orléans : un train, deux trams ; tout une fois agrandie", () => {
  const r = [{ line: ORL[2], destination: "Paris", minutes: [60] }, ...rows([ORL[0]])];
  assert.deepEqual(C.cardBlocks(r, false).blocks.map((x) => [x.family, x.rows.length]), [["train", 1], ["tram", 2]]);
  assert.equal(C.cardBlocks(r, false).more, false);
});
t("trois réseaux : au moins un départ chacun", () => {
  const r = rows([...ORL, l("metro", "A", "#111111", "gtfs:x:M")]);
  assert.deepEqual(C.cardBlocks(r, false).blocks.map((x) => x.rows.length), [1, 1, 1]);
});
t("à côté : les arrêts du même nom, les plus proches d'abord", () => {
  const st = (id, name, lat, ls) => ({ id, name, lat, lon: 2.337, distance_m: 0, modes: [...new Set(ls.map((x) => x.mode))], lines: ls });
  const m = st("m", "Pigalle", 48.88241, PIG), b = st("b", "Pigalle", 48.88243, [l("bus", "30"), l("bus", "N01")]), c = st("c", "Pigalle - Chaptal", 48.88095, [l("bus", "74")]), z = st("z", "Blanche", 48.8825, [l("bus", "68")]), loin = st("l", "Pigalle", 48.9, [l("bus", "1")]);
  const list = [z, loin, c, b, m];
  assert.deepEqual(C.beside(m, list).map((x) => x.id), ["b", "c"]);
  assert.deepEqual(C.beside(b, list).map((x) => x.id), ["m"]);
  assert.equal(C.lineCodes(b.lines), "30");
  assert.equal(C.lineCodes([l("bus", "N01"), l("bus", "N02")]), "N01, N02");
});
console.log(`✔ stations : ${ok} vérifications`);

// ---- V14, lot 7 (22/12) : la fiche réduite et les trois hauteurs de la feuille
{
  const { lineRows, withLines } = await import("../src/map/cardRows.ts");
  const { bodyPull, measured, sheetHeight, sheetLand } = await import("../src/map/stopSheetRules.ts");
  // FICHE-06 : la mesure d'une autre station ne compte pas, la sienne reste
  assert.equal(measured({ id: "a", h: 300 }, "a"), 300);
  assert.equal(measured({ id: "a", h: 300 }, "b"), null);
  assert.equal(measured(null, "a"), null);
  const L = (mode, code, id = `line:IDFM:${mode}${code}`) => ({ id, code, mode, color: "#000000" });
  const D = (line, destination, ...minutes) => ({ line, destination, minutes });
  // Place des Fêtes : la 11, la 7 bis et deux bus
  const pdf = [L("metro", "11"), L("metro", "7B"), L("bus", "48"), L("bus", "60")];
  let r = lineRows(pdf, [D(pdf[0], "Châtelet", 2, 5), D(pdf[0], "Rosny", 4, 6), D(pdf[2], "Gare du Nord", 6)]);
  assert.deepEqual(r.heavy.map((x) => [x.line.code, x.dirs.length]), [["7B", 0], ["11", 2]]);
  assert.deepEqual(r.bus.map((l) => l.code), ["48", "60"]);
  // Châtelet - Les Halles : les RER, puis les cinq métros, tous là, une seule fois
  const ch = [...["1", "4", "7", "11", "14"].map((c) => L("metro", c)), ...["A", "B", "D"].map((c) => L("rer", c)), L("metro", "4", "line:autre")];
  assert.deepEqual(lineRows(ch, []).heavy.map((x) => x.line.code), ["A", "B", "D", "1", "4", "7", "11", "14"]);
  // Jean Macé : on touche le M, l'arrêt connu n'a que le tram
  const jm = withLines({ id: "gtfs:lyon:11853", name: "Jean Macé", modes: ["tram", "bus"], lines: [L("tram", "T2"), L("bus", "35")] }, [L("tram", "T2"), L("metro", "B"), L("bus", "99")]);
  assert.deepEqual(jm.lines.map((l) => l.code), ["T2", "35", "B"]);
  assert.deepEqual(jm.modes, ["metro", "tram", "bus"]);
  const st0 = { lines: [L("metro", "12")] };
  assert.equal(withLines(st0, [L("metro", "12")]), st0);
  // les hauteurs : la moitié de l'écran au plus en réduit, jamais de vide en grand
  const S = { winH: 850, full: 760, head: 90, foot: 40, mid: 900, big: 1500 };
  // en grand, liste descendue : remonter la liste ne réduit jamais la feuille, même au tout premier relevé (0)
  for (const dy of [0, 1, 30, 300, -30]) assert.equal(bodyPull(2, true, false, dy), "scroll");
  assert.equal(bodyPull(2, true, true, 0), "wait");
  assert.equal(bodyPull(2, true, true, 12), "sheet");
  assert.equal(bodyPull(2, true, true, -12), "scroll");
  assert.equal(bodyPull(2, false, true, -12), "sheet");
  assert.equal(bodyPull(1, true, true, -12), "sheet");
  assert.equal(sheetHeight(0, S), 130);
  assert.equal(sheetHeight(1, S), 425);
  assert.equal(sheetHeight(2, S), 760);
  assert.equal(sheetHeight(1, { ...S, mid: 200 }), 290);
  assert.equal(sheetHeight(2, { ...S, big: 400 }), 490);
  assert.equal(sheetHeight(1, { ...S, mid: null }), null);
  // le doigt : vers le bas de la réduite à posée, encore vers le bas : fermée ; vers le haut : en grand
  assert.equal(sheetLand(350, 0.9, 1, S), 0);
  assert.equal(sheetLand(100, 0.9, 0, S), -1);
  assert.equal(sheetLand(60, 0, 0, S), -1);
  assert.equal(sheetLand(480, -0.9, 1, S), 2);
  assert.equal(sheetLand(430, 0, 1, S), 1);
  assert.equal(sheetLand(330, 0, 1, S), 0);
  assert.equal(sheetLand(560, 0, 1, S), 2);
  assert.equal(sheetLand(600, 0, 2, S), 1);
  assert.equal(sheetLand(150, 0, 2, S), 0);
  assert.equal(sheetLand(700, 0.9, 2, S), 1);
  assert.equal(sheetLand(500, -0.9, 1, S, false), 1);
  console.log("Lot 7 : fiche réduite et hauteurs de la feuille ok");
}
{
  const W = await import("../src/map/warnRules.ts");
  const T = (h, m, d = 22) => new Date(2026, 11, d, h, m).getTime();
  const now = T(23, 12);
  // Louvre - Rivoli, 4 min à pied : le métro dans 2 min n'est plus proposé
  assert.deepEqual(W.catchable([2, 7, 11, 16, 20], 4, now, now).map((x) => (x - now) / 60000), [7, 11, 16, 20]);
  assert.deepEqual(W.catchable([1, 2], 9, now, now).length, 2); // aucun à temps : ceux qui viennent, pour choisir quand même
  assert.equal(W.catchable([1, 2, 3, 4, 5, 6, 7], 0, now, now).length, 5);
  // « 5 min avant » un métro dans 2 min : impossible, jamais « à 23:12 » quand il est 23:12
  assert.equal(W.bestWhen("five", T(23, 14), 0, now), "pass");
  assert.equal(W.bestWhen("leave", T(23, 19), 4, now), "leave");
  assert.equal(W.bestWhen("leave", T(23, 19), 0, now), "five");
  assert.equal(W.bestWhen("five", T(23, 12), 0, now), null);
  assert.deepEqual(W.until(T(12, 31), T(10, 27)), { h: 2, m: 4 });
  assert.equal(W.wheelTime(now, 0, 0, 30), T(0, 30, 23)); // minuit et demi, ce soir
  assert.equal(W.wheelTime(now, 1, 8, 15), T(8, 15, 23));
  assert.deepEqual(W.wheelStart(T(10, 27)), { day: 0, h: 11, min: 30 });
  assert.deepEqual(W.wheelStart(T(23, 12)), { day: 0, h: 0, min: 15 });
  // l'horaire prévu bouge de 2 min : l'alerte aussi ; d'un quart d'heure : ce n'est pas le même métro
  const w = { station: {}, line: {}, destination: "Châtelet", pass: T(12, 31), when: "leave", walk: 4 };
  assert.equal(W.shifted(w, [T(12, 28), T(12, 33)], T(12, 0)), T(12, 33));
  assert.equal(W.shifted(w, [T(12, 31)], T(12, 0)), null);
  assert.equal(W.shifted(w, [T(12, 46)], T(12, 0)), null);
  assert.equal(W.watchDue(w, T(10, 27)), false);
  assert.equal(W.watchDue(w, T(11, 45)), true);
  console.log("Lot 7 : Prévenir ok");
}
{
  const P = await import("../src/passages.ts");
  const now = new Date(2026, 11, 21, 23, 35).getTime();
  const bus = (code) => ({ id: `b${code}`, code, mode: "bus" });
  const lines = ["138", "1440", "14", "37", "95", "N51", "14"].map(bus);
  const g = P.passageGroups(lines, [
    { line: bus("14"), directions: [{ destination: "Mairie", minutes: [26] }, { destination: "Gare", minutes: [12, 40] }] },
    { line: bus("138"), directions: [{ destination: "Général Leclerc", minutes: [355] }] },
    { line: bus("N51"), directions: [{ destination: "Saint-Lazare", minutes: [95] }] },
  ], { b37: 365, b95: null, b1440: undefined }, now);
  assert.deepEqual(g.map((x) => [x.title, x.rows.map((r) => r.line.code)]), [["Bientôt", ["14"]], ["Demain matin", ["N51", "138", "37"]], ["Pas de passage annoncé", ["95", "1440"]]]);
  assert.equal(g.flatMap((x) => x.rows).length, 6); // toutes les lignes, une seule fois
  assert.deepEqual([g[0].rows[0].first, g[0].rows[0].other], [{ destination: "Gare", min: 12 }, { destination: "Mairie", min: 26 }]);
  assert.equal(P.whenText(355, now), "5:30");
  assert.equal(P.whenText(89, now), "89 min");
  assert.equal(P.placeTitle(lines), "Bus de la gare");
  assert.equal(P.placeTitle([{ id: "1", code: "4", mode: "metro" }, ...lines]), "Métro et bus de la gare");
  assert.equal(P.placeTitle([{ id: "1", code: "4" }, { id: "2", code: "T3a", mode: "tram" }, ...lines]), "Métro, tram et bus de la gare");
  // Ermont à 23 h 35 : le RER C repasse à 6 h 25
  assert.equal(P.absentLine({ time: "06:25", days: 1, minutes: 410 }, now), "Plus de train ce soir, premier à 6:25");
  assert.equal(P.absentLine({ time: "0:20", days: 1, minutes: 45 }, now), "Prochain train à 0:20");
  assert.equal(P.absentLine({ time: "6:25", days: 0 }, new Date(2026, 11, 22, 0, 40).getTime()), "Plus de train cette nuit, premier à 6:25");
  assert.equal(P.absentLine({ time: "18:10", days: 0 }, new Date(2026, 11, 22, 14, 0).getTime()), "Prochain train à 18:10");
  assert.equal(P.absentLine({ unknown: true }, now), null);
  console.log("Lot 7 : gares et bus ok");
}
