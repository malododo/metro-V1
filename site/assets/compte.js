"use strict";
/* Compte : connexion par code reçu par e-mail (le même compte que l'appli), écrans, stations, page « Chez moi ». */
let ME = null, picked = null, pages = [];

document.addEventListener("DOMContentLoaded", () => {
  $("#f1").addEventListener("submit", askCode);
  $("#f2").addEventListener("submit", sendCode);
  $("#again").addEventListener("click", () => { $("#f2").hidden = true; $("#f1").hidden = false; $("#email").focus(); });
  $("#logout").addEventListener("click", () => { store.del("token"); store.del("me"); location.reload(); });
  $("#chezForm").addEventListener("submit", createChez);
  attachSearch($("#cSearch"), {
    near: () => store.get("at"),
    onPick: (st) => { picked = st; $("#cSearch input").value = st.name; $("#cPicked").hidden = false; $("#cPicked").textContent = `Station choisie : ${st.name}${st.city ? " (" + st.city + ")" : ""}`; },
  });
  start();
});

async function start() {
  if (!store.get("token")) { $("#out").hidden = false; return; }
  try { ME = await api("/account", { auth: true }); }
  catch (e) {
    if (e.status === 401) { store.del("token"); store.del("me"); $("#out").hidden = false; return; }
    $("#in").hidden = false; $("#hello").textContent = "Compte"; $("#screens").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return;
  }
  store.set("me", { name: ME.name });
  paintIn();
}

function setErr(form, msg) { const p = form.querySelector(".err"); p.textContent = msg || ""; p.hidden = !msg; }

async function askCode(ev) {
  ev.preventDefault();
  const f = ev.target, email = $("#email").value.trim();
  setErr(f); f.querySelector("button").disabled = true;
  try {
    const r = await api("/account/code", { method: "POST", body: { email } });
    $("#sentTo").textContent = email;
    $("#fname").hidden = !!r.exists; $("#fname").required = !r.exists;
    f.hidden = true; $("#f2").hidden = false; $("#code").focus();
  } catch (e) { setErr(f, e.message); }
  f.querySelector("button").disabled = false;
}

async function sendCode(ev) {
  ev.preventDefault();
  const f = ev.target;
  setErr(f); f.querySelector("button").disabled = true;
  try {
    const body = { email: $("#email").value.trim(), code: $("#code").value.trim() };
    if (!$("#fname").hidden) body.name = $("#fname").value.trim();
    const r = await api("/account/code/confirm", { method: "POST", body });
    store.set("token", r.token);
    ME = r.account;
    store.set("me", { name: ME.name });
    $("#out").hidden = true;
    paintIn();
  } catch (e) { setErr(f, e.message); }
  f.querySelector("button").disabled = false;
}

function paintIn() {
  $("#in").hidden = false;
  $("#hello").textContent = ME.name ? "Bonjour " + ME.name : "Bonjour";
  $("#mail").textContent = ME.email;
  $("#openApp").href = APP_URL;
  const nav = $(".nav a[href='/compte']");
  if (nav) { nav.textContent = ME.name || "Mon compte"; nav.classList.remove("in"); }
  const screens = [...(ME.devices || []), ...(ME.shared || [])];
  $("#screens").innerHTML = screens.length
    ? screens.map((d) => `<div class="row"><span class="dir">${esc(d.name)}</span><span class="mut" style="font-size:14px">${d.by ? "partagé par " + esc(d.by) : "relié à ce compte"}</span></div>`).join("")
    : `<div class="empty">Aucun écran relié. Reliez-en un depuis l’appli.</div>`;
  $("#cScreen").innerHTML = (ME.devices || []).map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
  $("#cName").value = ME.name || "";
  paintFavs();
  loadPages();
}

function paintFavs() {
  const list = favs.all();
  $("#favs").innerHTML = list.length
    ? list.map((s) => `<div class="row"><a class="dir" href="${esc(stationUrl(s))}" style="color:inherit">${esc(s.name)}</a><button class="link" type="button" data-id="${esc(s.id)}">Retirer</button></div>`).join("")
    : `<div class="empty">Aucune station. Ouvrez une station et touchez « Ajouter à mes stations ».</div>`;
  for (const b of $("#favs").querySelectorAll("button")) b.addEventListener("click", () => { favs.toggle({ id: b.dataset.id }); paintFavs(); });
}

async function loadPages() {
  try { pages = await api("/site/chez", { auth: true }); } catch (e) { pages = []; }
  const own = ME.devices || [];
  $("#chezList").innerHTML = pages.map((p) => {
    const url = location.origin + "/chez/" + p.slug;
    return `<div class="card pad" data-s="${esc(p.slug)}">
      <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:10px"><b>${esc(p.device_name || "Écran")}</b><span class="mut">${esc(p.station.name)}</span></div>
      <div class="copy"><span>${esc(url)}</span><button class="btn2" type="button" data-a="copy" style="height:36px">Copier</button></div>
      <div class="bar"><button class="btn2" type="button" data-a="toggle">${p.on ? "Désactiver" : "Réactiver"}</button><button class="btn2" type="button" data-a="del">Supprimer</button>${p.on ? "" : `<span class="mut" style="align-self:center">Désactivée</span>`}</div></div>`;
  }).join("");
  for (const b of $("#chezList").querySelectorAll("button")) b.addEventListener("click", () => pageAction(b));
  const free = own.filter((d) => !pages.some((p) => p.device_name === d.name));
  $("#chezForm").hidden = !own.length;
  if (!own.length) $("#chezList").insertAdjacentHTML("beforeend", `<div class="card pad mut">Reliez d’abord un écran à votre compte depuis l’appli.</div>`);
  if (free.length) $("#cScreen").value = free[0].id;
}

async function pageAction(b) {
  const slug = b.closest("[data-s]").dataset.s, p = pages.find((x) => x.slug === slug);
  if (b.dataset.a === "copy") return copyText(location.origin + "/chez/" + slug);
  try {
    if (b.dataset.a === "toggle") await api(`/site/chez/${slug}/on?on=${!p.on}`, { method: "PUT", auth: true });
    if (b.dataset.a === "del") { if (!confirm("Supprimer cette page ? Le lien ne marchera plus.")) return; await api(`/site/chez/${slug}`, { method: "DELETE", auth: true }); }
  } catch (e) { toast(e.message); }
  loadPages();
}

async function createChez(ev) {
  ev.preventDefault();
  const f = ev.target;
  setErr(f);
  if (!picked) { setErr(f, "Choisissez votre station dans la liste."); return; }
  f.querySelector("button[type=submit]").disabled = true;
  try {
    await api("/site/chez", { method: "POST", auth: true, body: {
      device_id: $("#cScreen").value, name: $("#cName").value.trim(), station_id: picked.id, station_name: picked.name,
      lat: picked.lat, lon: picked.lon, walk: Math.max(0, Math.min(40, parseInt($("#cWalk").value, 10) || 0)) } });
    toast("Page créée");
    picked = null; $("#cSearch input").value = ""; $("#cPicked").hidden = true;
    loadPages();
  } catch (e) { setErr(f, e.message); }
  f.querySelector("button[type=submit]").disabled = false;
}
