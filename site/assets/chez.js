"use strict";
/* « Chez moi » : la page que l'on donne à ses invités. Venir (depuis leur position), rentrer (les derniers passages
   et l'heure de partir de chez l'hôte), laisser un mot sur son écran. */
const SLUG = (location.pathname.match(/^\/chez\/([a-z0-9-]{3,40})/) || [])[1] || new URLSearchParams(location.search).get("s") || "";
let H = null;  // l'hôte : {name, walk, station}

document.addEventListener("DOMContentLoaded", async () => {
  try { H = await api("/site/chez/" + encodeURIComponent(SLUG)); }
  catch (e) { $("#gone").hidden = false; return; }
  document.title = "Chez " + H.name + " · " + document.title.split(" · ").pop();
  $("#title").textContent = "Chez " + H.name;
  $("#where").textContent = `Station ${H.station.name}${H.walk ? `, ${H.walk} min à pied` : ""}`;
  $("#motLab").textContent = "Laisser un mot à " + H.name;
  $("#chez").hidden = false;
  $("#comeBtn").addEventListener("click", come);
  $("#mot").addEventListener("submit", sendMot);
  try { const n = store.get("myName"); if (n) $("#motFrom").value = n; } catch (e) {}
  rentrer();
  maintenant(); everyVisible(maintenant, 30000);
});

async function come() {
  const btn = $("#comeBtn"), err = $("#comeErr");
  err.hidden = true; btn.disabled = true; btn.textContent = "Recherche…";
  try {
    const at = await locate();
    const p = new URLSearchParams({ from_id: `${at.lon};${at.lat}`, to_id: H.station.id, from_name: "Votre position", to_name: H.station.name, count: "3" });
    const r = await api("/journey?" + p);
    const j = (r.journeys || [])[0];
    if (!j) throw new Error("Pas de trajet trouvé depuis ici pour le moment");
    const rides = (j.legs || []).filter((l) => l.kind === "ride");
    const legs = rides.map((l) => `<div class="row">${badge(l.line)}<span class="dir">${esc(l.from)} → ${esc(l.to)}</span><span class="mut num">${esc(l.dep)}</span></div>`).join("");
    const arrive = addMin(j.arr, H.walk || 0);
    $("#come").innerHTML = `<div class="mut" style="font-size:14px">Depuis votre position</div>
      <div style="display:flex;align-items:baseline;gap:10px;margin:6px 0 4px"><span class="big">${esc(arrive)}</span><span class="mut">chez ${esc(H.name)}</span></div>
      <div class="mut" style="font-size:14.5px;margin-bottom:6px">Départ ${esc(j.dep)} · ${j.minutes} min de trajet${j.transfers ? ` · ${j.transfers} correspondance${j.transfers > 1 ? "s" : ""}` : ""}</div>${legs}`;
  } catch (e) {
    err.textContent = e.status === 422 ? "Ce trajet passe par deux réseaux différents : cherchez-le dans l’appli." : e.message;
    err.hidden = false; btn.disabled = false; btn.textContent = "Utiliser ma position";
  }
}

function addMin(hm, m) {
  const [h, mi] = String(hm).split(":").map(Number);
  if (isNaN(h)) return hm;
  const t = (h * 60 + mi + m + 1440) % 1440;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

async function rentrer() {
  const box = $("#home");
  let board;
  try { board = await api(`/site/station?id=${encodeURIComponent(H.station.id)}&name=${encodeURIComponent(H.station.name)}`); }
  catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const rails = board.lines.filter((e) => e.line.mode !== "bus").slice(0, 4);
  const pick = rails.length ? rails : board.lines.slice(0, 3);
  const res = await Promise.all(pick.map((e) => api(`/site/last?station_id=${encodeURIComponent(H.station.id)}&line_id=${encodeURIComponent(e.line.id)}`).then((r) => ({ e, r })).catch(() => ({ e, r: { directions: [] } }))));
  const rows = [];
  for (const { e, r } of res) for (const d of r.directions) {
    const leave = addMin(d.last, -((H.walk || 0) + 2));
    rows.push(`<div class="row" style="min-height:62px">${badge(e.line)}<span class="dir">${esc(d.destination || "Tous sens")}<small class="mut" style="display:block;font-size:13.5px">partir de chez ${esc(H.name)} à ${esc(leave)}</small></span><span class="t">${esc(d.last)}</span></div>`);
  }
  box.innerHTML = rows.length
    ? `<div class="mut" style="font-size:14px;padding:12px 0 2px">Derniers passages à ${esc(H.station.name)}</div>${rows.join("")}`
    : `<div class="empty">Pas d’horaires prévus pour ce soir</div>`;
}

async function maintenant() {
  try {
    const b = await api(`/site/station?id=${encodeURIComponent(H.station.id)}&name=${encodeURIComponent(H.station.name)}`);
    const flat = [];
    for (const e of b.lines) for (const d of e.directions || []) flat.push({ line: e.line, directions: [d] });
    $("#now").innerHTML = flat.slice(0, 5).map(dirRows).join("") || `<div class="empty">Pas de passage dans l’heure</div>`;
  } catch (e) { $("#now").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function sendMot(ev) {
  ev.preventDefault();
  const note = $("#motNote"), btn = ev.target.querySelector("button");
  const text = $("#motText").value.trim(), sender = $("#motFrom").value.trim();
  if (!text) return;
  btn.disabled = true;
  try {
    await api(`/site/chez/${encodeURIComponent(SLUG)}/mot`, { method: "POST", body: { text, sender } });
    store.set("myName", sender);
    $("#motText").value = "";
    note.className = "ok"; note.textContent = `Envoyé. Il s’affiche sur l’écran de ${H.name} à sa prochaine mise à jour.`;
  } catch (e) { note.className = "err"; note.textContent = e.message; }
  btn.disabled = false;
}
