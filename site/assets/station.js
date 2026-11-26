"use strict";
/* Une station : toutes ses lignes en direct (les bus s'ouvrent à la demande), les derniers passages de ce soir. */
const P = new URLSearchParams(location.search);
const ST = { id: P.get("id") || "", name: P.get("n") || "", lat: P.get("lat"), lon: P.get("lon") };
const ORDER = ["metro", "rer", "train", "tram", "bus"];
const open = new Set();      // bus ouverts
let data = null;

document.addEventListener("DOMContentLoaded", () => {
  attachSearch($("#q"), { near: () => (ST.lat ? { lat: ST.lat, lon: ST.lon } : store.get("at")) });
  if (!ST.id) { location.replace("/"); return; }
  if (ST.name) setName(ST.name);
  $("#full").href = "/plein?" + new URLSearchParams({ id: ST.id, n: ST.name || "" });
  paintFav();
  $("#fav").addEventListener("click", () => { favs.toggle({ id: ST.id, name: data ? data.station.name : ST.name, lat: ST.lat, lon: ST.lon }); paintFav(); toast(favs.has(ST.id) ? "Ajoutée à vos stations" : "Retirée de vos stations"); });
  $("#share").addEventListener("click", async () => {
    const url = location.origin + stationUrl({ id: ST.id, name: data ? data.station.name : ST.name });
    if (navigator.share) { try { await navigator.share({ title: document.title, url }); } catch (e) {} } else copyText(url);
  });
  $("#src").textContent = source(ST.id);
  load();
  everyVisible(load, 30000);
});

function setName(n) { $("#name").textContent = n; document.title = n + " · " + document.title.split(" · ").pop(); }
function paintFav() { $("#fav").textContent = favs.has(ST.id) ? "Dans mes stations ✓" : "Ajouter à mes stations"; }
function source(id) {
  if (id.startsWith("ch:")) return "Données : transport.opendata.ch · Page mise à jour toutes les 30 secondes";
  if (id.startsWith("gtfs:") || id.startsWith("nav:")) return "Données ouvertes du réseau (transport.data.gouv.fr) · Page mise à jour toutes les 30 secondes";
  return "Données : Île-de-France Mobilités · Page mise à jour toutes les 30 secondes";
}

async function load() {
  try {
    const q = new URLSearchParams({ id: ST.id, name: ST.name || "" });
    if (ST.lat) { q.set("lat", ST.lat); q.set("lon", ST.lon); }
    data = await api("/site/station?" + q);
  } catch (e) {
    $("#live").innerHTML = `<span class="dot off"></span>${esc(e.message)}`;
    if (!data) $("#board").innerHTML = `<div class="card pad"><p class="err" style="margin:0">${esc(e.message)}</p><div class="bar"><button class="btn2" id="retry" type="button">Réessayer</button></div></div>`;
    if (!data) $("#retry").addEventListener("click", load);
    return;
  }
  setName(data.station.name);
  $("#live").innerHTML = data.demo
    ? `<span class="dot off"></span>Données du réseau partiellement ou totalement indisponibles · ${esc(data.time)}`
    : `<span class="dot"></span>Mise à jour · ${esc(data.time)}`;
  paint();
  if (!$("#last").dataset.done) last();
  for (const id of open) loadBus(id);
}

function paint() {
  const groups = {};
  for (const e of data.lines) (groups[e.line.mode] = groups[e.line.mode] || []).push(e);
  let html = "";
  for (const m of ORDER) {
    const g = groups[m];
    if (!g) continue;
    const eager = g.filter((e) => e.directions !== null);
    const lazy = g.filter((e) => e.directions === null);
    html += `<h2 class="lab">${MODE_NAME[m]}</h2>`;
    if (eager.length) html += `<div class="card">${eager.map(dirRows).join("")}</div>`;
    if (lazy.length) {
      html += `<div class="card"><div class="chips">${lazy.map((e) => `<button type="button" data-l="${esc(e.line.id)}" aria-expanded="${open.has(e.line.id)}" aria-label="${MODE_NAME[m]} ${esc(e.line.code)} : voir les passages">${badge(e.line)}</button>`).join("")}</div>`;
      html += lazy.filter((e) => open.has(e.line.id)).map((e) => `<div class="sub" id="bus-${cssId(e.line.id)}">${busCache[e.line.id] ? dirRows(busCache[e.line.id]) : skeleton(1)}</div>`).join("");
      html += `</div>`;
    }
  }
  if (!data.lines.length) html = `<div class="card pad mut">Aucune ligne trouvée pour cette station.</div>`;
  const warn = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>`;
  const alerts = (data.alerts || []).map((a) => `<div class="alert${a.upcoming ? " soon" : ""}">${warn}<div><b>${esc(a.upcoming ? "Travaux à venir" : a.kind === "travaux" ? "Travaux" : "Trafic perturbé")}${a.line_labels && a.line_labels.length ? " · " + esc(a.line_labels.join(", ")) : ""}</b>${esc(a.short || a.text)}</div></div>`).join("");
  $("#board").innerHTML = (alerts ? `<div style="margin-top:22px">${alerts}</div>` : "") + html;
  for (const b of $("#board").querySelectorAll(".chips button")) b.addEventListener("click", () => {
    const id = b.dataset.l;
    if (open.has(id)) open.delete(id); else { open.add(id); loadBus(id); }
    paint();
  });
}

const busCache = {};
const cssId = (s) => s.replace(/[^a-zA-Z0-9]/g, "_");
async function loadBus(id) {
  try {
    busCache[id] = await api(`/site/line?station_id=${encodeURIComponent(ST.id)}&line_id=${encodeURIComponent(id)}`);
  } catch (e) { busCache[id] = { line: (data.lines.find((x) => x.line.id === id) || {}).line, directions: [], error: true }; }
  const el = document.getElementById("bus-" + cssId(id));
  if (el) el.innerHTML = dirRows(busCache[id]);
}

async function last() {
  const box = $("#last");
  box.dataset.done = "1";
  const lines = data.lines.filter((e) => e.line.mode !== "bus").slice(0, 5);
  const pick = lines.length ? lines : data.lines.slice(0, 3);
  if (!pick.length) { box.innerHTML = `<div class="empty">Pas d’horaires prévus</div>`; return; }
  const res = await Promise.all(pick.map((e) => api(`/site/last?station_id=${encodeURIComponent(ST.id)}&line_id=${encodeURIComponent(e.line.id)}`).then((r) => ({ e, r })).catch(() => ({ e, r: { directions: [] } }))));
  const rows = [];
  for (const { e, r } of res) for (const d of r.directions) rows.push(`<div class="row">${badge(e.line)}<span class="dir">${esc(d.destination || "Tous sens")}</span><span class="t">${esc(d.last)}</span></div>`);
  box.innerHTML = rows.join("") || `<div class="empty">Derniers passages indisponibles pour ce soir</div>`;
}
