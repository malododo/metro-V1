// V14 (MAP-07) : au premier usage de la carte, une seule fois : « Garder Nantes hors ligne ? ». Oui : la ville du Domicile
// est rangée sur le téléphone (la même chose que Réglages › Hors ligne, zone « Ma ville », en Wi-Fi seulement). Non : on
// n'en reparle plus ; le réglage reste au même endroit.
import { useEffect, useRef } from "react";

import { BACKEND } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { t } from "@/src/i18n";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { nativePreload } from "@/src/map/nativePreload";
import { netDown } from "@/src/netState";
import { quiet } from "@/src/quiet";
import { storage } from "@/src/utils/storage";

const KEY = "map_offline"; // le même réglage que src/sections/carte.tsx
export const OFFER_KEY = "map_offline_offer";
type Saved = { on?: boolean; wifi?: boolean; zone?: "lieux" | "ville" | "region"; at?: number; bytes?: number; items?: number };
type Home = { lat: number; lon: number; city?: string; label?: string };

const read = async (): Promise<Saved> => {
  try {
    return JSON.parse(String((await storage.getItem(KEY, "")) || "{}")) ?? {};
  } catch {
    return {};
  }
};

let running = false;
async function download(home: Home, onWait: () => void) {
  if (running) return;
  running = true;
  const s = await read();
  const job = nativePreload({ api: `${BACKEND}/api`, lat: home.lat, lon: home.lon, wifiOnly: s.wifi !== false, zone: s.zone ?? "ville" }, (m) => {
    if (m.type === "ready") job.send({ type: "start" });
    else if (m.type === "wait") (running = false), onWait();
    else if (m.type === "error") running = false;
    else if (m.type === "done") {
      running = false;
      if (!m.stopped) read().then((x) => x.on && storage.setItem(KEY, JSON.stringify({ ...x, at: m.at }))).catch(quiet("offlineOffer:done"));
    } else if (m.type === "stat") read().then((x) => x.on && storage.setItem(KEY, JSON.stringify({ ...x, bytes: m.bytes, items: m.items }))).catch(quiet("offlineOffer:stat"));
  });
}

/** calm : la carte est à l'écran, rien d'ouvert dessus. */
export function useOfflineOffer(home: Home | null | undefined, calm: boolean, say: (text: string) => void) {
  const done = useRef(false);
  const lat = home?.lat;
  const lon = home?.lon;
  useEffect(() => {
    if (!calm || done.current || !nativeMapAvailable || !home || lat == null || lon == null) return;
    // la carte d'abord : la question vient quand elle est posée depuis un moment
    const id = setTimeout(async () => {
      if (netDown()) return;
      const s = await read();
      if (s.on) {
        done.current = true;
        if (!s.at) download(home, () => undefined).catch(quiet("offlineOffer:reprise")); // demandé, mais pas de Wi-Fi ce jour-là
        return;
      }
      if (s.at || (await storage.getItem(OFFER_KEY, ""))) {
        done.current = true;
        return;
      }
      done.current = true;
      await storage.setItem(OFFER_KEY, "1");
      iosAlert(`Garder ${home.city || t("votre ville")} hors ligne ?`, "La carte s’ouvrira même sans réseau. Téléchargement en Wi-Fi seulement.", [
        { text: "Non merci", style: "cancel" },
        {
          text: "Garder",
          onPress: () => {
            storage
              .setItem(KEY, JSON.stringify({ ...s, on: true, wifi: true, zone: "ville" }))
              .then(() => (say(t("Téléchargement de la carte…")), download(home, () => say(t("En attente du Wi-Fi.")))))
              .catch(quiet("offlineOffer:garder"));
          },
        },
      ]);
    }, 4000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calm, lat, lon]);
}
