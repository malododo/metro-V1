"use strict";
/* Accueil : « Où allez-vous ? », vos stations, Autour de moi, raccourcis, le dernier passage de ce soir. */
const MODE_WORD = { metro: "métro", rer: "RER", train: "train", tram: "tram", bus: "bus" };

document.addEventListener("DOMContentLoaded", async () => {
  attachSearch($("#q"), { near: () => store.get("at") });
  paintMine();
  setFull();
  $("#locBtn").addEventListener("click", () => near(true));
  if (store.get("at") && await locationGranted()) near(false);
  everyVisible(() => { paintMine(); if (store.get("nearOn")) near(false); }, 45000);
});

/* « Plein écran » ouvre la première station gardée (ou la plus proche) ; sans station, il propose d'en chercher une */
function setFull(st) {
  const s = favs.all()[0] || st;
  const a = $("#scFull");
  if (s) { a.href = "/plein?" + new URLSearchParams({ id: s.id, n: s.name || "" }); a.onclick = null; }
  else a.onclick = (e) => { e.preventDefault(); $("#q input").focus(); toast("Choisissez d’abord une station"); };
}

/* l'état du trafic d'une station, comme dans l'appli : « Trafic normal », « Perturbé · … », « Travaux · … » */
function stateLine(board) {
  const bad = (board.lines || []).find((e) => e.state && e.state.kind !== "travaux");
  const works = (board.lines || []).find((e) => e.state && e.state.kind === "travaux");
  const e = bad || works;
  if (!e) return `<span class="state">Trafic normal</span>`;
  return `<span class="state ${bad ? "bad" : "works"}">${esc(`${bad ? "Perturbé" : "Travaux"} · ${e.line.code} · ${e.state.text}`)}</span>`;
}

async function paintMine() {
  const list = favs.all().slice(0, 3);
  $("#mine").hidden = !list.length;
  if (!list.length) return;
  const box = $("#mineList");
  if (!box.children.length) box.innerHTML = list.map(() => `<div class="card">${skeleton(2)}</div>`).join("");
  const cards = await Promise.all(list.map(async (s) => {
    let rows = "", state = "";
    try {
      const r = await api(`/site/station?id=${encodeURIComponent(s.id)}&name=${encodeURIComponent(s.name || "")}`);
      const flat = [];
      for (const e of r.lines) for (const d of e.directions || []) flat.push({ line: e.line, directions: [d] });
      rows = flat.slice(0, 3).map(dirRows).join("") || `<div class="empty">Pas de passage dans l’heure</div>`;
      state = r.demo ? '<small class="mut">Horaires incomplets</small>' : stateLine(r);
    } catch (e) { rows = `<div class="empty">${esc(e.message)}</div>`; }
    return `<div class="card"><a class="row" href="${esc(stationUrl(s))}" style="min-height:62px"><span class="stname"><b>${esc(s.name)}</b>${state}</span><span class="chev">›</span></a>${rows}</div>`;
  }));
  box.innerHTML = cards.join("");
}

async function near(ask) {
  const err = $("#locErr");
  let at = store.get("at");
  try {
    if (ask || !at) { $("#locBtn").textContent = "…"; at = await locate(); }
  } catch (e) {
    err.textContent = e.message; err.hidden = false; $("#locBtn").textContent = "Trouver les arrêts autour de moi"; return;
  }
  err.hidden = true;
  store.set("nearOn", true);
  $("#nearAsk").hidden = true;
  const box = $("#near");
  if (!box.querySelector(".row")) box.innerHTML = `<div class="card">${skeleton(4)}</div>`;
  let r;
  try { r = await api(`/around?lat=${at.lat}&lon=${at.lon}`); }
  catch (e) { box.innerHTML = `<div class="card pad"><p class="err" style="margin:0">${esc(e.message)}</p></div>`; return; }
  if (r.demo) { box.innerHTML = '<div class="empty">Horaires à proximité indisponibles pour le moment.</div>'; $("#tonight").hidden = true; return; }
  const sts = (r.stations || []).filter((s) => s.lines && s.lines.length);
  if (!sts.length) { box.innerHTML = `<div class="card pad mut">Pas de station à pied d’ici. Cherchez-en une ci-dessus.</div>`; $("#tonight").hidden = true; return; }
  box.innerHTML = `<h2 class="lab">Autour de moi</h2>` + sts.map((s) => {
    const rows = s.lines.map((e) => badge(e.line)).join("");
    const url = stationUrl({ id: s.id, name: s.name });
    return `<div class="card"><a class="row" href="${esc(url)}"><span class="dir"><b>${esc(s.name)}</b> <span class="mut">· ${s.walk_minutes} min à pied</span></span><span class="chev">›</span></a><div class="chips" aria-label="Lignes à cet arrêt">${rows}</div></div>`;
  }).join("");
  setFull({ id: sts[0].id, name: sts[0].name });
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
