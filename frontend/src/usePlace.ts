// Où est le téléphone ? À la maison (près de l'adresse de l'écran), au travail (près de l'adresse du trajet retour),
// ailleurs, ou inconnu (localisation non autorisée). Sert à n'afficher « Partez » qu'à la maison et « Rentrer » qu'au travail.
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import type { Address, Station } from "@/src/api";
import { storage } from "@/src/utils/storage";

export type Place = "home" | "work" | "away" | "unknown";
const NEAR_M = 450;

function dist(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export async function placeEnabled() {
  return (await storage.getItem("place_aware", true as boolean)) !== false;
}

export function usePlace(home?: Address | Station | null, work?: Address | Station | null): Place {
  const [place, setPlace] = useState<Place>("unknown");
  useEffect(() => {
    if (Platform.OS === "web") return;
    let alive = true;
    const check = async () => {
      try {
        if (!(await placeEnabled())) return alive && setPlace("unknown");
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return alive && setPlace("unknown");
        const pos = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        if (!pos || !alive) return;
        const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        if (home && dist(me, home) < NEAR_M) setPlace("home");
        else if (work && dist(me, work) < NEAR_M) setPlace("work");
        else setPlace("away");
      } catch {
        if (alive) setPlace("unknown");
      }
    };
    check();
    const sub = AppState.addEventListener("change", (st) => st === "active" && check());
    return () => {
      alive = false;
      sub.remove();
    };
  }, [home?.lat, home?.lon, work?.lat, work?.lon]);
  return place;
}
