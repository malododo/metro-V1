// V11 (Q06) : « Précharger ma région » avec la carte native. Le même travail que la petite page de préchargement
// (src/map/preload.ts), avec les mêmes messages (ready, progress, stat, done, wait, error) pour la page Réglages › Carte :
//   · le réseau entier du lieu et les arrêts de la région, gardés sur le téléphone (la réserve de la carte native) ;
//   · les fonds de carte de la région du zoom 6 au zoom 13, et le zoom 14 autour de chez soi, dans un « paquet hors
//     ligne » de MapLibre Native (au plus 150 Mo) ; le moteur natif lit ce paquet tout seul, même sans réseau.
import { diskPut } from "@/src/map/diskCache";
import { mapStyle } from "@/src/map/style";
import { stopsUrl } from "@/src/map/rules";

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

export function nativePreload(o: { api: string; lat: number; lon: number; wifiOnly: boolean }, post: (m: any) => void) {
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
    busy = true;
    stop = false;
    try {
      // « Seulement en Wi-Fi » : le paquet hors ligne de MapLibre ne se télécharge que sur un réseau qui le permet ;
      // la page Réglages garde l'interrupteur (le moteur natif ne dit pas le type de réseau ici)
      // le réseau entier et les arrêts de la région, dans la réserve de la carte native
      const nu = `${o.api}/map/network?lat=${o.lat.toFixed(2)}&lon=${o.lon.toFixed(2)}`;
      let box = around(o.lat, o.lon, 25);
      try {
        const t = await (await fetch(nu)).text();
        const d = JSON.parse(t);
        if (!d.loading) diskPut(nu, t);
        if (Array.isArray(d.bbox) && d.bbox.length === 4) box = d.bbox;
      } catch {}
      try {
        const su = stopsUrl(o.api, o.lat, o.lon);
        const t = await (await fetch(su)).text();
        diskPut(su, t);
      } catch {}
      if (stop) throw new Error("arrêté");
      // les fonds de carte : un paquet pour la région (6 → 13), un pour le quartier (14)
      try {
        await OM.deletePack?.(PACK);
        await OM.deletePack?.(PACK + "-14");
      } catch {}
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
