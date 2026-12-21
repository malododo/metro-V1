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
