"use strict";
/* Accueil : recherche, vos stations, autour de vous, le dernier passage de ce soir. */
const MODE_WORD = { metro: "métro", rer: "RER", train: "train", tram: "tram", bus: "bus" };

document.addEventListener("DOMContentLoaded", async () => {
  attachSearch($("#q"), { near: () => store.get("at") });
  paintMine();
  $("#locBtn").addEventListener("click", () => near(true));
  if (store.get("at") && await locationGranted()) near(false);
  everyVisible(() => { paintMine(); if (store.get("nearOn")) near(false); }, 45000);
});

async function paintMine() {
  const list = favs.all().slice(0, 3);
  $("#mine").hidden = !list.length;
  if (!list.length) return;
  const box = $("#mineList");
  if (!box.children.length) box.innerHTML = list.map(() => `<div class="card">${skeleton(2)}</div>`).join("");
  const cards = await Promise.all(list.map(async (s) => {
    let rows = "";
    try {
      const r = await api(`/site/station?id=${encodeURIComponent(s.id)}&name=${encodeURIComponent(s.name || "")}`);
      const flat = [];
      for (const e of r.lines) for (const d of e.directions || []) flat.push({ line: e.line, directions: [d] });
      rows = flat.slice(0, 3).map(dirRows).join("") || `<div class="empty">Pas de passage dans l’heure</div>`;
    } catch (e) { rows = `<div class="empty">${esc(e.message)}</div>`; }
    return `<div class="card"><a class="row" href="${esc(stationUrl(s))}"><span class="dir" style="font-weight:600">${esc(s.name)}</span><span class="chev">›</span></a>${rows}</div>`;
  }));
  box.innerHTML = cards.join("");
}

async function near(ask) {
  const err = $("#locErr");
  let at = store.get("at");
  try {
    if (ask || !at) { $("#locBtn").textContent = "Recherche de votre position…"; at = await locate(); }
  } catch (e) {
    err.textContent = e.message; err.hidden = false; $("#locBtn").textContent = "Utiliser ma position"; return;
  }
  store.set("nearOn", true);
  const box = $("#near");
  if (!box.querySelector(".row")) box.innerHTML = `<div class="card">${skeleton(4)}</div>`;
  let r;
  try { r = await api(`/around?lat=${at.lat}&lon=${at.lon}`); }
  catch (e) { box.innerHTML = `<div class="card pad"><p class="err" style="margin:0">${esc(e.message)}</p></div>`; return; }
  const sts = (r.stations || []).filter((s) => s.lines && s.lines.length);
  if (!sts.length) { box.innerHTML = `<div class="card pad mut">Pas de station à pied d’ici. Cherchez-en une ci-dessus.</div>`; $("#tonight").hidden = true; return; }
  box.innerHTML = sts.map((s) => {
    const rows = s.lines.map((e) => dirRows(e)).join("");
    const url = stationUrl({ id: s.id, name: s.name });
    return `<div class="card"><a class="row" href="${esc(url)}"><span class="dir"><b>${esc(s.name)}</b> <span class="mut">· ${s.walk_minutes} min à pied</span></span><span class="chev">›</span></a>${rows}</div>`;
  }).join("");
  tonight(sts[0]);
}

async function tonight(st) {
  const first = (st.lines || []).find((e) => e.line.mode !== "bus") || (st.lines || [])[0];
  if (!first) return;
  try {
    const r = await api(`/site/last?station_id=${encodeURIComponent(st.id)}&line_id=${encodeURIComponent(first.line.id)}`);
    const d = (r.directions || [])[0];
    if (!d) return;
    $("#tonightTxt").textContent = `Ce soir, dernier ${MODE_WORD[first.line.mode] || ""} ${first.line.code}${d.destination ? " vers " + d.destination : ""}`;
    $("#tonightT").textContent = d.last;
    $("#tonight").hidden = false;
  } catch (e) { /* pas d'horaires prévus : on ne montre rien */ }
}
