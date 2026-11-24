"use strict";
/* Info trafic : l'état des lignes de vos stations gardées et de la station la plus proche. */
document.addEventListener("DOMContentLoaded", async () => {
  const list = favs.all().slice(0, 4);
  const at = store.get("at");
  if (at && await locationGranted()) {
    try {
      const r = await api(`/around?lat=${at.lat}&lon=${at.lon}`);
      const s = (r.stations || [])[0];
      if (s && !list.some((x) => x.id === s.id)) list.push({ id: s.id, name: s.name });
    } catch (e) {}
  }
  const box = $("#tr");
  if (!list.length) {
    box.innerHTML = `<div class="card pad"><p style="margin:0 0 12px">Gardez une station (bouton « Ajouter à mes stations ») ou activez « Autour de moi » sur l’accueil : son trafic s’affichera ici.</p><a class="btn2" href="/">Chercher une station</a></div>`;
    return;
  }
  const res = await Promise.all(list.map((s) => api(`/site/station?id=${encodeURIComponent(s.id)}&name=${encodeURIComponent(s.name || "")}`).catch((e) => ({ error: e.message, station: s }))));
  const seen = new Set();
  box.innerHTML = res.map((r) => {
    if (r.error) return `<h2 class="lab">${esc(r.station.name)}</h2><div class="card"><div class="empty">${esc(r.error)}</div></div>`;
    const rows = r.lines.filter((e) => e.directions !== null && !seen.has(e.line.id) && seen.add(e.line.id)).map((e) => {
      const st = e.state;
      const txt = st ? `${st.kind === "travaux" ? "Travaux" : "Perturbé"} · ${st.text}` : "Trafic normal";
      return `<div class="row" style="min-height:58px">${badge(e.line)}<span class="stname"><span class="state${st ? (st.kind === "travaux" ? " works" : " bad") : ""}" style="font-size:15px;white-space:normal">${esc(txt)}</span></span></div>`;
    }).join("");
    return rows ? `<h2 class="lab"><a href="${esc(stationUrl(r.station))}" style="color:inherit">${esc(r.station.name)}</a></h2><div class="card">${rows}</div>` : "";
  }).join("") || `<div class="card pad mut">Toutes ces lignes sont déjà affichées plus haut.</div>`;
});
