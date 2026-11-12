// Page Téléphone à la carte (8.0) : ses blocs, montrés ou non, dans l'ordre choisi (gardé sur ce téléphone)
import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";

export type PhoneBlockKey = "journey" | "around" | "lines" | "shortcuts" | "today";
export type PhoneBlock = { key: PhoneBlockKey; on: boolean };
export const PHONE_BLOCKS: { key: PhoneBlockKey; label: string; sub: string; icon: string; tint: string }[] = [
  { key: "journey", label: "Itinéraire", sub: "« Où allez-vous ? », vos lieux et vos trajets", icon: "route", tint: "#0A84FF" },
  { key: "around", label: "Autour de moi", sub: "Les arrêts les plus proches", icon: "navigation", tint: "#30B0C7" },
  { key: "lines", label: "Vos lignes", sub: "L’état de vos lignes", icon: "activity", tint: "#FF9500" },
  { key: "shortcuts", label: "Raccourcis", sub: "Me prévenir, trafic, carte, widgets, tableau", icon: "layout-grid", tint: "#5856D6" },
  { key: "today", label: "Aujourd’hui", sub: "Agenda, anniversaires, météo", icon: "calendar-days", tint: "#FF2D55" },
];
const DEFAULT: PhoneBlock[] = PHONE_BLOCKS.map((b) => ({ key: b.key, on: true }));
const KEY = "phone_blocks_v1";

let mem: PhoneBlock[] | null = null;
const subs = new Set<(b: PhoneBlock[]) => void>();

function normalize(list: PhoneBlock[]): PhoneBlock[] {
  const known = list.filter((b) => PHONE_BLOCKS.some((x) => x.key === b.key));
  for (const d of DEFAULT) if (!known.some((b) => b.key === d.key)) known.push(d); // un bloc ajouté par une mise à jour
  return known;
}

export function usePhoneBlocks(): [PhoneBlock[], (b: PhoneBlock[]) => void] {
  const [list, setList] = useState<PhoneBlock[]>(mem ?? DEFAULT);
  useEffect(() => {
    subs.add(setList);
    if (!mem)
      storage
        .getItem(KEY, "")
        .then((raw) => {
          try {
            const v = raw ? normalize(JSON.parse(String(raw))) : DEFAULT;
            mem = v;
            subs.forEach((f) => f(v));
          } catch {}
        })
        .catch(() => undefined);
    return () => {
      subs.delete(setList);
    };
  }, []);
  const save = (b: PhoneBlock[]) => {
    mem = normalize(b);
    subs.forEach((f) => f(mem!));
    storage.setItem(KEY, JSON.stringify(mem)).catch(() => undefined);
  };
  return [list, save];
}
