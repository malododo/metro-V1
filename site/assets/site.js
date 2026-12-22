/* Le site : ce qui sert à toutes les pages (appels au serveur, badges de lignes, recherche, stations gardées). */
"use strict";

const API = (() => {
  try { const q = new URLSearchParams(location.search).get("api"); if (q) localStorage.setItem("api", q); } catch (e) {}
  try { return (localStorage.getItem("api") || "") + "/api"; } catch (e) { return "/api"; }
})();
const APP_URL = "/app/";  // l'appli dans le navigateur (export web d'Expo), servie par Caddy si elle est là

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

async function api(path, { method = "GET", body, auth = false, timeout = 15000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && store.get("token")) headers.Authorization = "Bearer " + store.get("token");
  try {
    const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    let data = null;
    try { data = await r.json(); } catch (e) {}
    if (!r.ok) {
      const err = new Error((data && typeof data.detail === "string" && data.detail) || "Le serveur ne répond pas comme prévu");
      err.status = r.status;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === "AbortError") { const err = new Error("Le serveur met trop de temps à répondre"); err.status = 0; throw err; }
    if (e.status === undefined) { const err = new Error("Pas de connexion au serveur"); err.status = 0; throw err; }
    throw e;
  } finally { clearTimeout(t); }
}

/* ---------- lignes ---------- */
function badge(line) {
  const l = line || {};
  const mode = l.mode || "bus";
  const cls = mode === "rer" || mode === "train" ? "b sq" : mode === "bus" ? "b bus" : mode === "tram" ? "b tram" : "b";
  const bg = l.color || "#000", fg = l.text_color || "#fff";
  const style = mode === "tram" ? `background:#fff;color:${bg}` : `background:${bg};color:${fg}`;
  return `<span class="${cls}" style="${esc(style)}" aria-label="${esc(MODE_NAME[mode] || "")} ${esc(l.code)}">${esc(l.code)}</span>`;
}
const MODE_NAME = { metro: "Métro", rer: "RER", train: "Train", tram: "Tram", bus: "Bus" };

function minutes(m) {
  if (m == null) return "";
  if (m <= 0) return `<span class="min now">À quai</span>`;
  return `<span class="min">${m}<small>min</small></span>`;
}

function dirRows(entry) {
  const dirs = entry.directions || [];
  if (!dirs.length) return `<div class="row">${badge(entry.line)}<span class="dir mut">${entry.error ? "Horaires indisponibles" : "Pas de passage dans l’heure"}</span></div>`;
  return dirs.map((d) => `<div class="row">${badge(entry.line)}<span class="dir">${esc(d.destination)}</span>${minutes(d.minutes[0])}<span class="next">${d.minutes[1] != null ? d.minutes[1] : ""}</span></div>`).join("");
}

function skeleton(n = 3) { return Array.from({ length: n }, () => `<div class="sk"><i></i></div>`).join(""); }

/* ---------- stations ---------- */
function stationUrl(st) {
  // V14 (SITE-02) : une station s'ouvre sur la carte de l'appli, avec sa fiche
  const p = new URLSearchParams({ stop: st.id });
  if (st.name) p.set("nom", st.name);
  if (st.lat != null) { p.set("lat", (+st.lat).toFixed(5)); p.set("lon", (+st.lon).toFixed(5)); }
  return "/app/carte?" + p.toString();
}
/* une adresse : le trajet jusque-là, dans l'appli */
function placeUrl(a) {
  const to = { id: `${(+a.lon).toFixed(5)};${(+a.lat).toFixed(5)}`, name: a.label, icon: "map-pin", sub: a.city || "" };
  return "/app/itineraire?" + new URLSearchParams({ here: "1", to: JSON.stringify(to) });
}
const PIN = '<span class="pin"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6 7-11.5A7 7 0 0 0 5 9.5C5 15 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></span>';
const favs = {
  all() { return store.get("stations", []); },
  has(id) { return favs.all().some((s) => s.id === id); },
  toggle(st) {
    const list = favs.all();
    const i = list.findIndex((s) => s.id === st.id);
    if (i >= 0) list.splice(i, 1); else list.unshift({ id: st.id, name: st.name, lat: st.lat, lon: st.lon });
    store.set("stations", list.slice(0, 8));
    return i < 0;
  },
};

/* ---------- recherche ---------- */
function attachSearch(root, { onPick, near, places = false } = {}) {
  const input = $("input", root);
  const box = $(".results", root);
  let timer = 0, seq = 0, items = [], sel = -1;
  const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); sel = -1; };
  const pick = (st) => { close(); if (onPick) onPick(st); else location.href = st.place ? placeUrl(st) : stationUrl(st); };
  const paint = () => {
    if (!items.length) { box.innerHTML = `<div class="empty">${places ? "Rien trouvé à ce nom" : "Aucune station trouvée"}</div>`; return; }
    box.innerHTML = items.map((s, i) => {
      if (s.place) return `<a class="res" role="option" id="r${i}" aria-selected="${i === sel}" href="${esc(placeUrl(s))}" data-i="${i}">${PIN}<span class="t">${esc(s.label)}<small>${esc(s.city || "")}</small></span></a>`;
      const ls = (s.lines || []).slice(0, 6).map(badge).join("");
      const where = [...new Set([s.city, ...(s.network_label || "").split(" · ")].filter(Boolean))].join(" · ");
      return `<a class="res" role="option" id="r${i}" aria-selected="${i === sel}" href="${esc(stationUrl(s))}" data-i="${i}"><span class="t">${esc(s.name)}<small>${esc(where)}</small></span><span class="ls">${ls}</span></a>`;
    }).join("");
  };
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { close(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      const p = new URLSearchParams({ q });
      const at = near && near();
      if (at) { p.set("lat", at.lat); p.set("lon", at.lon); }
      // les stations dès qu'elles arrivent, puis les adresses à la suite ; une seule des deux suffit
      let st = null, pl = places && q.length > 2 ? null : [], why = "";
      const show = () => {
        if (my !== seq) return;
        items = [...(st || []).slice(0, places ? 5 : 8), ...(pl || []).slice(0, 4).map((a) => ({ ...a, place: true }))];
        if (!items.length && (st === null || pl === null)) return;
        sel = -1;
        if (!items.length && why) box.innerHTML = `<div class="empty">${esc(why)}</div>`; else paint();
        box.hidden = false; input.setAttribute("aria-expanded", "true");
      };
      api("/stations/search?" + p).then((r) => { st = r.stations || []; }, (e) => { st = []; why = e.message; }).then(show);
      if (pl === null) api("/geo/search?fast=1&" + p).then((r) => { pl = r.results || []; }, () => { pl = []; }).then(show);
    }, 220);
  });
  input.addEventListener("keydown", (e) => {
    if (box.hidden || !items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; paint(); }
    else if (e.key === "Enter") { e.preventDefault(); pick(items[Math.max(sel, 0)]); }
    else if (e.key === "Escape") close();
  });
  box.addEventListener("click", (e) => { const a = e.target.closest(".res"); if (!a) return; e.preventDefault(); pick(items[+a.dataset.i]); });
  document.addEventListener("click", (e) => { if (!root.contains(e.target)) close(); });
}

/* ---------- position ---------- */
function locate() {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(new Error("Votre navigateur ne donne pas la position"));
    navigator.geolocation.getCurrentPosition(
      (p) => { const at = { lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5) }; store.set("at", at); ok(at); },
      (e) => ko(new Error(e.code === 1 ? "Position refusée : autorisez-la dans votre navigateur" : "Position introuvable pour le moment")),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  });
}
async function locationGranted() {
  try { return (await navigator.permissions.query({ name: "geolocation" })).state === "granted"; } catch (e) { return false; }
}

/* ---------- divers ---------- */
function toast(text) {
  const t = document.createElement("div");
  t.className = "toast"; t.setAttribute("role", "status"); t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2400);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Lien copié"); } catch (e) { prompt("Copiez le lien :", text); }
}
function everyVisible(fn, ms) {
  let id = setInterval(() => { if (!document.hidden) fn(); }, ms);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) fn(); });
  return () => clearInterval(id);
}
function hhmm(d = new Date()) { return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }); }

/* l'en-tête : « Se connecter » devient « Mes transports » quand OptiGo est déjà réglé dans ce navigateur (même adresse que
   l'appli : le code de l'écran y est gardé) */
document.addEventListener("DOMContentLoaded", () => {
  const a = $(".nav .in");
  if (a && store.get("device_id")) { a.textContent = "Mes transports"; a.href = APP_URL; }
});
