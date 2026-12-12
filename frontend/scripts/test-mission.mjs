// Mission « stabiliser l'interface » (12/12) : tests des corrections de logique pure, sans dépendance.
//   node --experimental-strip-types scripts/test-mission.mjs
import assert from "node:assert/strict";
import { answerPick, pickOnMap, pickPending } from "../src/mapPick.ts";
import { minuteChoices, slotDuration } from "../src/slotTime.ts";
import { chooseSize } from "../src/tileSize.ts";

// ---- P0.2 : choisir sur la carte — une visite, une réponse, au bon demandeur
const pushes = [];
const router = { push: (r) => pushes.push(r) };

// 1. un choix normal : la réponse arrive à celui qui a demandé
{
  const p = pickOnMap(router, { want: "any", title: "D’où partez-vous ?" });
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].params.want, "any");
  assert.ok(pickPending());
  answerPick({ kind: "station", id: "s1", name: "Nation", lat: 48.8, lon: 2.4 });
  assert.equal((await p).id, "s1");
  assert.ok(!pickPending());
}
// 2. le bug : un double appui ouvrait deux cartes ; maintenant une seule, et les deux attentes ont la même réponse
{
  pushes.length = 0;
  const a = pickOnMap(router, { want: "any", title: "Où allez-vous ?" });
  const b = pickOnMap(router, { want: "any", title: "Où allez-vous ?" });
  assert.equal(pushes.length, 1, "une seule carte ouverte");
  assert.equal(a, b);
  answerPick({ kind: "place", label: "12 rue X", city: "Paris", lat: 1, lon: 2 });
  assert.equal((await a).label, "12 rue X");
}
// 3. une autre demande (un autre champ) remplace l'ancienne : l'ancienne reçoit « rien », pas le choix suivant
{
  pushes.length = 0;
  const from = pickOnMap(router, { want: "any", title: "D’où partez-vous ?" });
  const to = pickOnMap(router, { want: "any", title: "Où allez-vous ?" });
  assert.equal(pushes.length, 2);
  assert.equal(await from, null, "l'ancienne attente n'hérite pas du choix suivant");
  answerPick({ kind: "station", id: "s2", name: "Bastille", lat: 1, lon: 2 });
  assert.equal((await to).id, "s2");
}
// 4. Annuler (la carte se ferme sans choix) : null, une seule fois ; une réponse tardive ne va à personne
{
  const p = pickOnMap(router, { want: "place" });
  answerPick(null);
  assert.equal(await p, null);
  answerPick({ kind: "station", id: "late", name: "x", lat: 0, lon: 0 }); // ne doit rien casser
  assert.ok(!pickPending());
}
// 5. une seconde plus tard, la même demande rouvre bien la carte (ce n'est plus un double appui)
{
  pushes.length = 0;
  const realNow = Date.now;
  const t0 = realNow();
  Date.now = () => t0;
  const a = pickOnMap(router, { want: "place" });
  Date.now = () => t0 + 1500;
  const b = pickOnMap(router, { want: "place" });
  Date.now = realNow;
  assert.equal(pushes.length, 2);
  assert.equal(await a, null);
  answerPick(null);
  assert.equal(await b, null);
}

// ---- P1.4 : Programme — la durée affichée et les minutes de la roue
assert.equal(slotDuration("22:30", "06:30"), "8 h");
assert.equal(slotDuration("23:45", "00:00"), "15 min");
assert.equal(slotDuration("06:30", "09:00"), "2 h 30");
assert.equal(slotDuration("09:00", "18:00"), "9 h");
// le bug : début = fin affichait « 24 h », alors que le serveur (transit.in_window) n'allume jamais ce moment
assert.equal(slotDuration("08:00", "08:00"), null);
// un ancien moment à 08:53 : la roue garde 53 (avant, elle affichait « 00 » pour 08:59 et « 45 » pour 08:53)
assert.deepEqual(minuteChoices(53), [0, 15, 30, 45, 53]);
assert.deepEqual(minuteChoices(59), [0, 15, 30, 45, 59]);
assert.deepEqual(minuteChoices(7), [0, 7, 15, 30, 45]);
assert.deepEqual(minuteChoices(30), [0, 15, 30, 45]);

// ---- P1.5 : « Ajouter un raccourci » n'envoie jamais une taille interdite
const S = (...ok) => [1, 2, 4].map((v, i) => ({ value: v, ok: ok[i] }));
assert.equal(chooseSize(S(true, true, true), 4), 4);
assert.equal(chooseSize(S(true, true, false), 4), 1, "la grille s'est remplie : on retombe sur une taille possible");
assert.equal(chooseSize(S(false, true, false), 1), 2);
assert.equal(chooseSize(S(false, false, false), 1), null, "plus de place : rien n'est ajouté");
assert.equal(chooseSize(null, 2), 2, "page sans choix de taille");

console.log("test-mission : ok — choisir sur la carte (5 cas), Programme, tailles de raccourcis");
