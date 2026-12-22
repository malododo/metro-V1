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

// ---- V14 (QA-03) : 50 vraies recherches (réponses réelles du serveur le 21/12, scripts/fixtures/recherche50.json,
// tirées par l'essai de l'API en mode « brut ») et le premier résultat attendu. Elles ont fait corriger le serveur le
// 21/12 : « St Lazare », « Hôtel de Ville » depuis Lyon, « Montparnasse », les villes des réseaux régionaux.
{
  const fs = await import("node:fs");
  const fx = JSON.parse(fs.readFileSync(new URL("./fixtures/recherche50.json", import.meta.url), "utf8"));
  const S = (n) => `S:${n}`, P = (n) => `P:${n}`;
  const want = {
    "Châtelet": S("Châtelet"), "chatelet": S("Châtelet"), "Gare de Lyon": S("Gare de Lyon"), "gare du nord": S("Gare du Nord"),
    "St Lazare": S("Saint-Lazare"), "Saint-Lazare": S("Saint-Lazare"), "Montparnasse": S("Montparnasse - Bienvenüe"),
    "République": S("République"), "Nation": S("Nation"), "Bastille": S("Bastille"), "La Défense": S("La Défense"),
    "Etoile": S("Charles de Gaulle - Étoile"), "Charles de Gaulle Etoile": S("Charles de Gaulle - Étoile"), "Opéra": S("Opéra"),
    "Concorde": S("Concorde"), "Trocadero": S("Trocadéro"), "Bercy": S("Bercy"), "Austerlitz": S("Gare d'Austerlitz"),
    "Denfert": S("Denfert-Rochereau"), "Porte Maillot": S("Porte Maillot"), "CDG": [S("Aéroport CDG 1 (Terminal 3)"), S("Aéroport CDG (Terminal 2) - TGV")],
    "Orly": [S("Orly - Gaston Viens"), S("Orly Ville")], "Versailles Chantiers": S("Versailles Chantiers"),
    "Marne la Vallée": S("Marne-la-Vallée - Chessy"), "Nanterre Université": S("Nanterre - Université"), "Bécon": S("Bécon-les-Bruyères"),
    "Tour Eiffel": [S("Champ de Mars Tour Eiffel"), P("Tour Eiffel")], "Louvre": [S("Louvre - Rivoli"), S("Palais Royal - Musée du Louvre")],
    "Sacré Coeur": [S("Sacré Coeur"), P("Basilique du Sacré-Cœur de Montmartre")], "Stade de France": S("Stade de France Saint-Denis"),
    "Bellecour": S("Bellecour"), "Part Dieu": [S("Part-Dieu Auditorium"), S("Gare Part-Dieu V.Merle"), S("Part-Dieu Villette Sud")],
    "Perrache": S("Perrache"), "Saxe Gambetta": S("Saxe - Gambetta"), "Vieux Port": S("Vieux-Port"), "Saint Charles": S("Saint-Charles"),
    "Castellane": S("Castellane"), "Capitole": S("Capitole"), "Jean Jaurès": S("Jean Jaurès"), "Matabiau": [P("Matabiau"), P("Gare de Toulouse-Matabiau")],
    "Quinconces": S("Quinconces"), "Gare Saint Jean": [S("Gare Saint-Jean"), S("Gare de Bordeaux Saint-Jean")], "Lille Flandres": S("Gare Lille Flandres"),
    "Lille Europe": S("Gare Lille Europe"), "Commerce": S("Commerce"), "Gare de Nantes": S("Gare de Nantes"), "Homme de Fer": S("Homme de Fer"),
    "Strasbourg gare": [S("Gare de Strasbourg"), P("Gare de Strasbourg-Ville")],
  };
  // « Hôtel de Ville » deux fois : depuis Lyon (le métro A et C) et depuis Bordeaux (le tram)
  const hdv = { lyon: S("Hôtel de Ville L. Pradel"), bordeaux: S("Hôtel de Ville") };
  const bad = [];
  let n = 0;
  for (const c of fx) {
    const h = mergeHits(c.q, [], c.stations, c.places, c.near);
    const top = h[0] ? (h[0].type === "station" ? S(h[0].st.name) : h[0].type === "place" ? P(h[0].p.label) : "mine") : "rien";
    const w = c.q === "Hôtel de Ville" ? (c.near.lat > 45 ? hdv.lyon : hdv.bordeaux) : want[c.q];
    assert.ok(w, `pas d'attendu pour « ${c.q} »`);
    if (!(Array.isArray(w) ? w : [w]).includes(top)) bad.push(`« ${c.q} » : ${top} (attendu ${w})`);
    // aucune ville fausse sur une station (réseaux régionaux : avant, « Cabriès » pour Castellane à Marseille)
    for (const s of c.stations) assert.ok(!["Cabriès", "Chailland", "Vannecrocq", "Pulnoy"].includes(s.city), `« ${c.q} » : ${s.name} à ${s.city}`);
    n++;
  }
  assert.equal(n, 50);
  assert.deepEqual(bad, []);
  console.log("QA-03 : 50 vraies recherches ok");
}

// V14 (22/12) : la ville tapée compte, et la gare n'est pas proposée deux fois
{
  const s = (id, name, lat, lon, city, network, modes) => ({ id, name, lat, lon, city, network, modes, lines: [], distance_m: null });
  const loin = ["Mairie d'Issy", "Mairie", "Bordeaux", "Hôtel de Ville", "La Borde Mairie", "Mairie de Clichy"].map((n, i) => s(`i${i}`, n, 48.8, 2.2, "Issy", "idf", ["metro"]));
  const h1 = mergeHits("Hotel de Ville Bordeaux", [], [...loin, s("bx", "Hôtel de Ville", 44.8377, -0.5764, "Bordeaux", "bordeaux", ["tram"])], [], { lat: 48.85, lon: 2.35 });
  if (h1[0].st?.id !== "bx") throw new Error("Bordeaux : " + JSON.stringify(h1[0]));
  const h2 = mergeHits("Paris Gare de Lyon", [], [s("gdl", "Gare de Lyon", 48.8445, 2.374, "", "idf", ["metro", "rer", "train"])], [{ id: "w", label: "Paris-Gare-de-Lyon", street: "Paris-Gare-de-Lyon", city: "", lat: 48.8448, lon: 2.3736 }], { lat: 48.85, lon: 2.35 });
  if (h2.length !== 1 || h2[0].st?.id !== "gdl") throw new Error("Gare de Lyon : " + JSON.stringify(h2));
  console.log("ville tapée et gare unique : ok");
}
