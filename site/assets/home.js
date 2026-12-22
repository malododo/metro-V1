"use strict";
/* Accueil (V14, SITE-02, maquette 1A) : chercher une station ou une adresse (l'appli s'ouvre dessus), et les stations gardées. */
document.addEventListener("DOMContentLoaded", () => {
  attachSearch($("#q"), { near: () => store.get("at"), places: true });
  paintMine();
  everyVisible(paintMine, 45000);
  // sur un iPhone : sa ligne d'abord, et elle ouvre l'appli avec le guide (SITE-03)
  const row = $("#poche .set > :last-child");
  if (row && /iPhone|iPad/.test(navigator.userAgent)) { row.href = "/app/?iphone=1"; row.parentElement.prepend(row); }
});

/* l'état du trafic d'une station, comme dans l'appli : « Trafic normal », « Perturbé · … », « Travaux · … » */
function stateLine(board) {
  const bad = (board.lines || []).find((e) => e.state && e.state.kind !== "travaux");
  const works = (board.lines || []).find((e) => e.state && e.state.kind === "travaux");
  const e = bad || works;
  if (!e) return `<span class="state">Trafic normal</span>`;
  return `<span class="state ${bad ? "bad" : "works"}">${esc(`${bad ? "Perturbé" : "Travaux"} · ${e.line.code} · ${e.state.text}`)}</span>`;
}

/* les stations gardées avec l'ancien site restent là : elles s'ouvrent maintenant sur la carte de l'appli */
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
