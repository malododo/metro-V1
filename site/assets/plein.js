"use strict";
/* Plein écran : le tableau d'une station, pour une tablette ou un écran posé au mur. L'écran reste allumé. */
const P = new URLSearchParams(location.search);
const ID = P.get("id") || "";

document.addEventListener("DOMContentLoaded", () => {
  if (!ID) { location.replace("/"); return; }
  $("#name").textContent = P.get("n") || "Station";
  $("#back").href = stationUrl({ id: ID, name: P.get("n") || "" });
  tick(); setInterval(tick, 1000);
  load(); everyVisible(load, 30000);
  keepAwake();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) keepAwake(); });
});

function tick() { $("#clock").textContent = hhmm(); }

async function load() {
  let r;
  try { r = await api(`/site/station?id=${encodeURIComponent(ID)}&name=${encodeURIComponent(P.get("n") || "")}`); }
  catch (e) { $("#upd").textContent = e.message + " · nouvel essai dans 30 s"; return; }
  $("#name").textContent = r.station.name;
  document.title = r.station.name + " · Plein écran";
  const rows = [];
  for (const e of r.lines) {
    if (e.directions === null) continue;
    for (const d of e.directions) rows.push({ e, d });
  }
  rows.sort((a, b) => ORDER_RANK(a.e.line.mode) - ORDER_RANK(b.e.line.mode));
  $("#rows").innerHTML = rows.slice(0, 8).map(({ e, d }) =>
    `<div class="row">${badge(e.line)}<span class="dir">${esc(d.destination)}</span>${minutes(d.minutes[0])}<span class="next">${d.minutes[1] != null ? d.minutes[1] + " min" : ""}</span></div>`).join("")
    || `<div class="row"><span class="dir mut">${r.demo ? "Horaires indisponibles" : "Pas de passage dans l’heure"}</span></div>`;
  $("#upd").textContent = (r.demo ? "Horaires indisponibles ou incomplets" : "Horaires") + " · mis à jour à " + r.time;
}
function ORDER_RANK(m) { return ["metro", "rer", "train", "tram", "bus"].indexOf(m); }

let lock = null;
async function keepAwake() {
  try { if ("wakeLock" in navigator && !lock) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } } catch (e) {}
}
