// V14 (MAP-04) : une station trouvée par la recherche se pose sur la station dessinée, jamais à côté.
import assert from "node:assert/strict";
import { drawnAt } from "../src/map/rules.ts";
const st = (name, lon, lat) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { kind: "st", name } });
const net = [st("Gare de Lyon", 2.37275, 48.84511), st("Laval", -0.76112, 48.07635), st("Hôtel de Ville", -0.5797, 44.8378), st("Laval Centre", -0.77, 48.0704)];
assert.deepEqual(drawnAt(net, { name: "Laval", lat: 48.0761, lon: -0.7608 }), [-0.76112, 48.07635]);
assert.deepEqual(drawnAt(net, { name: "Paris Gare de Lyon Hall 1 - 2", lat: 48.84495, lon: 2.37348 }), [2.37275, 48.84511]);
assert.deepEqual(drawnAt(net, { name: "Hotel de ville", lat: 44.8381, lon: -0.5799 }), [-0.5797, 44.8378]);
assert.equal(drawnAt(net, { name: "Bercy", lat: 48.8451, lon: 2.3728 }), null);
console.log("test-calage : ok");
