// V10.5 · « Personnaliser cette page » (accueil, partie Téléphone) : quels blocs on voit et dans quel ordre, quelles
// lignes et dans quel ordre, les minutes à droite ou rien. Gardé sur ce téléphone seulement. Les raccourcis gardent leur
// propre réglage (src/shortcuts.ts) ; la couleur du bandeau est celle de l'appli (Réglages › Apparence et langue).
import { onPrefs } from "@/src/prefsBus";
import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

export type PhoneBlock = "journey" | "lines" | "around" | "shortcuts";
export const PHONE_BLOCKS: { key: PhoneBlock; label: string; icon: string; tint: string }[] = [
  { key: "journey", label: "Où allez-vous ?", icon: "search", tint: "#0A84FF" },
  { key: "lines", label: "Mes lignes", icon: "activity", tint: "#34C759" },
  { key: "around", label: "Autour de moi", icon: "navigation", tint: "#30B0C7" },
  { key: "shortcuts", label: "Raccourcis", icon: "layout-grid", tint: "#FF9500" },
];
export type PhoneHome = { order: PhoneBlock[]; hidden: PhoneBlock[]; linesOrder: string[]; linesHidden: string[]; minutes: boolean };
export const DEFAULT_PHONE_HOME: PhoneHome = { order: ["journey", "lines", "around", "shortcuts"], hidden: [], linesOrder: [], linesHidden: [], minutes: true };
const KEY = "phone_home_v1";

/** Un réglage lu : les blocs connus, chacun une fois (un bloc oublié revient à la fin). */
export function normalizePhoneHome(x: unknown): PhoneHome {
  const o = (x && typeof x === "object" ? x : {}) as Partial<PhoneHome>;
  const known = PHONE_BLOCKS.map((b) => b.key);
  const order = (Array.isArray(o.order) ? o.order : []).filter((k, i, a): k is PhoneBlock => known.includes(k as PhoneBlock) && a.indexOf(k) === i);
  for (const k of known) if (!order.includes(k)) order.push(k);
  // V14 (point 2, décidé le 13/12) : « Où allez-vous ? » est toujours en haut, toujours là (il ne se range plus)
  order.splice(order.indexOf("journey"), 1);
  order.unshift("journey");
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").slice(0, 40) : []);
  return {
    order,
    hidden: strs(o.hidden).filter((k): k is PhoneBlock => known.includes(k as PhoneBlock) && k !== "journey"),
    linesOrder: strs(o.linesOrder),
    linesHidden: strs(o.linesHidden),
    minutes: o.minutes !== false,
  };
}

/** Les lignes dans l'ordre choisi (celles jamais rangées gardent l'ordre de l'écran, à la suite). */
export function orderLines<T>(rows: T[], codeOf: (r: T) => string, p: PhoneHome): T[] {
  const rank = (r: T) => {
    const i = p.linesOrder.indexOf(codeOf(r));
    return i < 0 ? 1000 : i;
  };
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

let mem: PhoneHome | null = null;
const subs = new Set<(p: PhoneHome) => void>();

const read = () =>
  storage.getItem(KEY, "").then((raw) => {
    let p = DEFAULT_PHONE_HOME;
    try {
      if (raw) p = normalizePhoneHome(JSON.parse(String(raw)));
    } catch (err) { noteQuiet("phoneHome:useEffect", err); }
    mem = p;
    subs.forEach((f) => f(p));
  });
onPrefs([KEY], () => void read().catch(() => undefined));

export function usePhoneHome(): [PhoneHome, (p: PhoneHome) => void] {
  const [v, setV] = useState<PhoneHome>(mem ?? DEFAULT_PHONE_HOME);
  useEffect(() => {
    subs.add(setV);
    if (!mem) read().catch(() => undefined);
    return () => {
      subs.delete(setV);
    };
  }, []);
  const save = (p: PhoneHome) => {
    mem = normalizePhoneHome(p);
    subs.forEach((f) => f(mem!));
    storage.setItem(KEY, JSON.stringify(mem)).catch(() => undefined);
  };
  return [v, save];
}
