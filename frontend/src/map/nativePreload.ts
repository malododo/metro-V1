// V11 (Q06) : « Précharger ma région » avec la carte native. Le même travail que la petite page de préchargement
// (src/map/preload.ts), avec les mêmes messages (ready, progress, stat, done, wait, error) pour la page Réglages › Carte :
//   · le réseau entier du lieu et les arrêts de la région, gardés sur le téléphone (la réserve de la carte native) ;
//   · les fonds de carte de la région du zoom 6 au zoom 13, et le zoom 14 autour de chez soi, dans un « paquet hors
//     ligne » de MapLibre Native (au plus 150 Mo) ; le moteur natif lit ce paquet tout seul, même sans réseau.
import { diskPut } from "@/src/map/diskCache";
import { mapStyle } from "@/src/map/style";
import { stopsUrl } from "@/src/map/rules";
import { onWifi } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

let ML: any = null;
try {
  ML = require("@maplibre/maplibre-react-native");
} catch {
  ML = null;
}

const PACK = "qh-region";
const BUDGET = 150 * 1048576;
const around = (lat: number, lon: number, km: number): [number, number, number, number] => {
  const dla = km / 111;
  const dlo = km / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return [lon - dlo, lat - dla, lon + dlo, lat + dla];
};

// V13, point 7 (Réglages › Hors ligne) : la zone gardée — autour de mes lieux (12 km), ma ville (25 km) ou toute la région
// du réseau (l'Île-de-France entière à Paris) ; « Seulement en Wi-Fi » attend vraiment le Wi-Fi
export type OfflineZone = "lieux" | "ville" | "region";
export function nativePreload(o: { api: string; lat: number; lon: number; wifiOnly: boolean; zone?: OfflineZone }, post: (m: any) => void) {
  const OM = ML?.OfflineManager;
  let stop = false;
  let busy = false;
  const stat = async () => {
    try {
      const packs = (await OM?.getPacks?.()) ?? [];
      let bytes = 0;
      let items = 0;
      for (const p of packs) {
        const st = await p.status?.().catch?.(() => null);
        bytes += st?.completedResourceSize ?? 0;
        items += st?.completedResourceCount ?? 0;
      }
      post({ type: "stat", bytes, items });
    } catch {
      post({ type: "stat", bytes: 0, items: 0 });
    }
  };
  const start = async () => {
    if (busy || !OM) {
      if (!OM) post({ type: "error", why: "pas de moteur natif" });
      return;
    }
    if (o.wifiOnly && !onWifi()) {
      post({ type: "wait" }); // « En attente du Wi-Fi. »
      return;
    }
    busy = true;
    stop = false;
    try {
      // « Seulement en Wi-Fi » : le paquet hors ligne de MapLibre ne se télécharge que sur un réseau qui le permet ;
      // la page Réglages garde l'interrupteur (le moteur natif ne dit pas le type de réseau ici)
      // le réseau entier et les arrêts de la région, dans la réserve de la carte native
      const nu = `${o.api}/map/network?lat=${o.lat.toFixed(2)}&lon=${o.lon.toFixed(2)}`;
      let box = around(o.lat, o.lon, o.zone === "lieux" ? 12 : 25);
      try {
        const t = await (await fetch(nu)).text();
        const d = JSON.parse(t);
        if (!d.loading) diskPut(nu, t);
        if ((o.zone ?? "region") === "region" && Array.isArray(d.bbox) && d.bbox.length === 4) box = d.bbox;
      } catch (err) { noteQuiet("nativePreload:start", err); }
      try {
        const su = stopsUrl(o.api, o.lat, o.lon);
        const t = await (await fetch(su)).text();
        diskPut(su, t);
      } catch (err) { noteQuiet("nativePreload:start", err); }
      if (stop) throw new Error("arrêté");
      // les fonds de carte : un paquet pour la région (6 → 13), un pour le quartier (14)
      try {
        await OM.deletePack?.(PACK);
        await OM.deletePack?.(PACK + "-14");
      } catch (err) { noteQuiet("nativePreload:start", err); }
      const style = JSON.stringify(mapStyle({ type: "plans", detail: "normal", show: { metro: true, rer: true, tram: true, bus: true, velib: false }, dark: false, lang: "fr" }));
      const pad = 0.04;
      const region: [number, number, number, number] = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
      const total = 2;
      let done = 0;
      const one = (name: string, bounds: number[], minZoom: number, maxZoom: number) =>
        new Promise<void>((res) => {
          try {
            OM.createPack(
              { name, mapStyle: style, bounds, minZoom, maxZoom, metadata: { at: Date.now() } },
              (_pack: any, st: any) => {
                const pct = Number(st?.percentage ?? 0);
                post({ type: "progress", done: Math.round(((done + pct / 100) / total) * 100), total: 100, bytes: st?.completedResourceSize ?? 0 });
                if ((st?.completedResourceSize ?? 0) > BUDGET || stop) {
                  OM.deletePack?.(name).catch?.(() => undefined);
                  res();
                } else if (pct >= 100 || st?.state === "complete" || st?.state === 2) res();
              },
              () => res(),
            );
          } catch {
            res();
          }
        });
      await one(PACK, region, 6, 13);
      done = 1;
      if (!stop) await one(PACK + "-14", around(o.lat, o.lon, 12), 14, 14);
      busy = false;
      post({ type: "done", at: Date.now(), capped: false, stopped: stop });
      stat();
    } catch (e: any) {
      busy = false;
      post({ type: "error", why: String(e?.message || e) });
    }
  };
  setTimeout(() => post({ type: "ready" }), 0);
  return {
    send(m: { type: string }) {
      if (m.type === "start") start();
      else if (m.type === "stop") stop = true;
      else if (m.type === "clear") {
        stop = true;
        Promise.resolve(OM?.resetDatabase?.() ?? OM?.deletePack?.(PACK))
          .catch(() => undefined)
          .then(stat);
      } else if (m.type === "stat") stat();
    },
  };
}

// V12 (point 2) : le fond de carte de la ville gardé sur le téléphone, tout seul. La zone de tes lieux (environ 20 km
// autour du Domicile, 10 km autour des autres lieux éloignés) est téléchargée une fois, en Wi-Fi seulement, puis refaite
// chaque mois ou quand un lieu change ; et la réserve ordinaire de la carte (ce qu'on a déjà regardé) passe à 250 Mo.
// Seul le fond vectoriel est rangé (pas les photos satellite ni le fond de secours) : environ 40 Mo pour Paris.
const AUTO = "qh-auto";
const AUTO_KEY = "map_auto";
const MONTH = 30 * 86400000;
let autoBusy = false;
export async function autoCityMap(spots: { lat: number; lon: number }[]) {
  const OM = ML?.OfflineManager;
  if (!OM || autoBusy || !spots.length) return;
  autoBusy = true;
  try {
    try {
      await OM.setMaximumAmbientCacheSize?.(250 * 1048576);
    } catch (err) { noteQuiet("nativePreload:autoCityMap", err); }
    // le Domicile d'abord (20 km), puis les lieux à plus de 15 km de lui (10 km chacun, trois au plus)
    const home = spots[0];
    const far = spots.slice(1).filter((p) => Math.hypot((p.lat - home.lat) * 111, (p.lon - home.lon) * 111 * Math.cos((home.lat * Math.PI) / 180)) > 15).slice(0, 3);
    const zones = [{ ...home, km: 20 }, ...far.map((p) => ({ ...p, km: 10 }))];
    const sig = zones.map((z) => `${z.lat.toFixed(2)},${z.lon.toFixed(2)},${z.km}`).join(";");
    let saved: { at?: number; sig?: string } = {};
    try {
      saved = JSON.parse(String((await storage.getItem(AUTO_KEY, "")) || "{}"));
    } catch (err) { noteQuiet("nativePreload:autoCityMap", err); }
    if (saved.sig === sig && saved.at && Date.now() - saved.at < MONTH) return;
    if (!onWifi()) return; // jamais sur les données mobiles : on réessaiera au prochain lancement
    const full: any = mapStyle({ type: "plans", detail: "normal", show: { metro: true, rer: true, tram: true, bus: true, velib: false }, dark: false, lang: "fr" });
    const style = JSON.stringify({ ...full, sources: { omt: full.sources.omt }, layers: full.layers.filter((l: any) => !l.source || l.source === "omt") });
    for (let i = 0; i < 4; i++) {
      try {
        await OM.deletePack?.(`${AUTO}-${i}`);
      } catch (err) { noteQuiet("nativePreload:autoCityMap", err); }
    }
    let ok = true;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      const done = await new Promise<boolean>((res) => {
        try {
          OM.createPack(
            { name: `${AUTO}-${i}`, mapStyle: style, bounds: around(z.lat, z.lon, z.km), minZoom: 6, maxZoom: 14, metadata: { at: Date.now(), auto: true } },
            (_p: any, st: any) => {
              if ((st?.completedResourceSize ?? 0) > BUDGET) {
                OM.deletePack?.(`${AUTO}-${i}`).catch?.(() => undefined);
                res(false);
              } else if (Number(st?.percentage ?? 0) >= 100 || st?.state === "complete" || st?.state === 2) res(true);
            },
            () => res(false),
          );
        } catch {
          res(false);
        }
      });
      ok = ok && done;
    }
    if (ok) await storage.setItem(AUTO_KEY, JSON.stringify({ at: Date.now(), sig }));
  } catch (err) { noteQuiet("nativePreload:autoCityMap", err); } finally {
    autoBusy = false;
  }
}
