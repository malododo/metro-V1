// Anniversaires : prochaine date, âge, rappels du matin et import depuis les contacts du téléphone.
// API « classique » d'expo-contacts (la racine du paquet expose une nouvelle API à classes où ces fonctions échouent)
import * as Contacts from "expo-contacts/legacy";
import { Platform } from "react-native";

import type { Birthday } from "@/src/api";
import { t } from "@/src/i18n";
import { loadNotifPrefs, Planned, replaceScheduled } from "@/src/notify";

export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// 29 février : fêté le 28 les années non bissextiles (comme sur l'objet)
export function occurrence(b: Birthday, year: number) {
  const day = b.month === 2 && b.day === 29 && !leap(year) ? 28 : b.day;
  return new Date(year, b.month - 1, day);
}
export function nextOccurrence(b: Birthday, from = new Date()) {
  const today = startOfDay(from);
  const d = occurrence(b, today.getFullYear());
  return d < today ? occurrence(b, today.getFullYear() + 1) : d;
}
export function daysUntil(b: Birthday, from = new Date()) {
  return Math.round((nextOccurrence(b, from).getTime() - startOfDay(from).getTime()) / 86400000);
}
export function ageAt(b: Birthday, when: Date) {
  return b.year ? when.getFullYear() - b.year : null;
}
export function dateLabel(b: Birthday) {
  return `${b.day === 1 ? "1er" : b.day} ${MONTHS[b.month - 1]}`;
}
export function whenLabel(n: number) {
  if (n === 0) return "Aujourd’hui";
  if (n === 1) return "Demain";
  if (n < 7) return `Dans ${n} jours`;
  if (n < 14) return "Dans 1 semaine";
  if (n < 31) return `Dans ${Math.floor(n / 7)} semaines`;
  const m = Math.round(n / 30.4);
  return m >= 12 ? "Dans 1 an" : `Dans ${m} mois`;
}
export function sortByNext(list: Birthday[], from = new Date()) {
  return [...list].sort((a, b) => daysUntil(a, from) - daysUntil(b, from) || a.name.localeCompare(b.name));
}
export const newBirthdayId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// Rappels : le matin même à 9 h, pour les 60 prochains jours (reprogrammés à chaque ouverture)
export async function scheduleBirthdays(list: Birthday[]) {
  const prefs = await loadNotifPrefs();
  if (!prefs.birthdays) return replaceScheduled("bday-", []);
  const out: Planned[] = [];
  for (const b of list) {
    const n = daysUntil(b);
    if (n > 60) continue;
    const d = nextOccurrence(b);
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0);
    const age = ageAt(b, d);
    out.push({
      id: `bday-${b.id}-${d.getFullYear()}`,
      title: t(`Anniversaire de ${b.name}`), // V10 : dans la langue de l’appli (les traductions existaient)
      body: age ? t(`${age} ans aujourd’hui`) : t("C’est aujourd’hui"),
      date: at,
      channel: "birthdays",
      data: { url: "/reglages/anniversaires" },
    });
  }
  await replaceScheduled("bday-", out.slice(0, 40));
}

// Contacts du téléphone qui ont une date d'anniversaire
export type ContactBirthday = Birthday & { contactId: string };
// « denied » : l'autorisation n'est pas donnée ; « error » : le téléphone n'a pas pu lire les contacts.
export async function contactBirthdays(): Promise<ContactBirthday[] | "denied" | "error"> {
  if (Platform.OS === "web") return "error";
  try {
    const cur = await Contacts.getPermissionsAsync();
    const p = cur.granted ? cur : await Contacts.requestPermissionsAsync();
    if (!p.granted) return "denied";
  } catch {
    return "denied";
  }
  let data: any[] = [];
  try {
    data = (await Contacts.getContactsAsync({ fields: [Contacts.Fields.Birthday, Contacts.Fields.FirstName, Contacts.Fields.Name] })).data as any[];
  } catch {
    try {
      data = (await Contacts.getContactsAsync({ fields: [Contacts.Fields.Birthday] })).data as any[]; // certains téléphones refusent les champs de nom
    } catch {
      return "error";
    }
  }
  const out: ContactBirthday[] = [];
  for (const c of data) {
    const bd = c.birthday;
    if (!bd || bd.day == null || bd.month == null) continue;
    const name = String(c.firstName || c.name || "").trim().slice(0, 40);
    if (!name) continue;
    // expo-contacts : mois de 0 à 11, comme les dates JavaScript
    out.push({ id: `c${c.id}`.slice(0, 40), contactId: String(c.id), name, day: bd.day, month: bd.month + 1, year: bd.year && bd.year > 1900 ? bd.year : null });
  }
  return sortByNext(out) as ContactBirthday[];
}
