// Sonde 9.0 : la carte vectorielle (MapLibre + OpenFreeMap) photographiée dans un vrai Chromium, à plusieurs endroits
const { chromium } = require("playwright");
const fs = require("fs");
const STOPS = [
  { id: "a", lat: 48.8846, lon: 2.3382, name: "Abbesses", color: "#6EC4E8", big: true, modes: "metro" },
  { id: "b", lat: 48.8826, lon: 2.3373, name: "Pigalle", color: "#FFCD00", big: true, modes: "metro" },
  { id: "c", lat: 48.8862, lon: 2.3409, name: "Lamarck - Caulaincourt", color: "#007852", big: true, modes: "metro" },
  { id: "d", lat: 48.8853, lon: 2.3350, name: "Rue des Abbesses", color: "#888", big: false, modes: "bus" },
];
(async () => {
  const b = await chromium.launch({ channel: "chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
  { const p0 = await b.newPage(); console.log("webgl:", await p0.evaluate(() => { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); })); await p0.close(); }
  const res = {};
  fs.mkdirSync("shots", { recursive: true });
  const pages = fs.readdirSync("pages").map((f) => f.replace(".html", ""));
  pages.push("paris_z15_fallback");
  for (const name of pages) {
    const ctx = await b.newContext({ viewport: { width: 412, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const msgs = [], errs = [];
    await page.addInitScript(() => { window.ReactNativeWebView = { postMessage: (m) => console.log("QH " + m) }; });
    page.on("console", (m) => { const t = m.text(); if (t.startsWith("QH ")) msgs.push(JSON.parse(t.slice(3))); else if (m.type() === "error") errs.push(t.slice(0, 200)); });
    page.on("pageerror", (e) => errs.push("pageerror " + String(e).slice(0, 200)));
    if (name.endsWith("_fallback")) await page.route(/tiles\.openfreemap\.org/, (r) => r.abort());
    const file = name.replace("_fallback", "");
    const t0 = Date.now();
    await page.goto(`http://localhost:8000/pages/${file}.html`);
    let ready = null;
    for (let i = 0; i < 120 && !ready; i++) { await page.waitForTimeout(250); ready = msgs.find((m) => m.type === "ready"); }
    const readyMs = ready ? Date.now() - t0 : null;
    if (ready && file.startsWith("paris")) {
      await page.evaluate((s) => { window.qh({ type: "stops", list: s }); window.qh({ type: "sel", id: "b" }); window.qh({ type: "me", p: { lat: 48.8838, lon: 2.3395 } }); }, STOPS);
      if (file === "paris_z17") await page.evaluate(() => window.qh({ type: "pin", p: { lat: 48.8594, lon: 2.3465 }, color: "#0A84FF" }));
    }
    // attendre que tout soit dessiné
    await page.evaluate(() => new Promise((r) => { if (!window.map) return r(); let done = false; window.map.once("idle", () => { done = true; r(); }); setTimeout(() => !done && r(), 20000); })).catch(() => {});
    await page.waitForTimeout(600);
    // un toucher sur une station, un appui long
    let tap = null;
    if (ready && file === "paris_z15") {
      const pt = await page.evaluate(() => { const p = window.map.project([2.3373, 48.8826]); return { x: p.x, y: p.y }; });
      await page.touchscreen.tap(pt.x, pt.y); await page.waitForTimeout(400);
      tap = msgs.filter((m) => m.type === "stop" || m.type === "press").slice(-1)[0] || null;
    }
    await page.screenshot({ path: `shots/${name}.png` });
    res[name] = { readyMs, raster: ready ? ready.raster : null, msgs: msgs.filter((m) => m.type !== "region").slice(0, 8), regions: msgs.filter((m) => m.type === "region").length, tap, errs: errs.slice(0, 6) };
    console.log(name, JSON.stringify(res[name]));
    await ctx.close();
  }
  fs.writeFileSync("shots/results.json", JSON.stringify(res, null, 1));
  await b.close();
})();
