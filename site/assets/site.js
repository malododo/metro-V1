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
  const p = new URLSearchParams({ id: st.id });
  if (st.name) p.set("n", st.name);
  if (st.lat != null) { p.set("lat", (+st.lat).toFixed(5)); p.set("lon", (+st.lon).toFixed(5)); }
  return "/station?" + p.toString();
}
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
function attachSearch(root, { onPick, near } = {}) {
  const input = $("input", root);
  const box = $(".results", root);
  let timer = 0, seq = 0, items = [], sel = -1;
  const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); sel = -1; };
  const pick = (st) => { close(); if (onPick) onPick(st); else location.href = stationUrl(st); };
  const paint = () => {
    if (!items.length) { box.innerHTML = `<div class="empty">Aucune station trouvée</div>`; return; }
    box.innerHTML = items.map((s, i) => {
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
      try {
        const r = await api("/stations/search?" + p);
        if (my !== seq) return;
        items = (r.stations || []).slice(0, 8);
      } catch (e) { if (my !== seq) return; items = []; box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; box.hidden = false; return; }
      sel = -1; paint(); box.hidden = false; input.setAttribute("aria-expanded", "true");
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

/* l'en-tête : « Se connecter » devient le prénom une fois connecté */
document.addEventListener("DOMContentLoaded", () => {
  const a = $(".nav .in");
  const me = store.get("me");
  if (a && store.get("token") && me) { a.textContent = me.name || "Mon compte"; a.classList.remove("in"); a.style.fontWeight = "600"; }
  const menu = $(".mobile-menu");
  if (menu) {
    document.addEventListener("click", (event) => {
      if (!menu.contains(event.target) || event.target.closest(".mobile-menu a")) menu.open = false;
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu.open) {
        menu.open = false;
        $("summary", menu).focus();
      }
    });
  }
});
