// V14 (point 4) : l'heure en anglais, les mots de l'heure et la grille des Mots croisés — le même calcul que l'objet
// (esp32/metro_display/logic.h : englishTime, timeKeyWords, crossLayout), pour que l'aperçu montre ce qu'il dessine.
import { frenchTime } from "@/src/components/EinkClock";

export function englishTime(hour: number, minute: number): [string, string] {
  const NUM = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  let m5 = Math.floor((minute + 2) / 5) * 5;
  let h = hour;
  if (m5 === 60) {
    m5 = 0;
    h = (h + 1) % 24;
  }
  const to = m5 > 30;
  if (to) h = (h + 1) % 24;
  const hw = h === 0 ? "midnight" : h === 12 ? "noon" : NUM[h % 12];
  if (m5 === 0) return [hw, h === 0 || h === 12 ? "" : "o'clock"];
  const m = to ? 60 - m5 : m5;
  const MIN = ["", "five", "ten", "quarter", "twenty", "twenty-five", "half"];
  return [`${MIN[m / 5]} ${to ? "to" : "past"}`, hw];
}

export const timeWords = (hour: number, minute: number, en: boolean): [string, string] => (en ? englishTime(hour, minute) : frenchTime(hour, minute));

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** les mots de l'heure en capitales sans accent (3 lettres et plus, sans HEURE(S), PAST, CLOCK), au plus 4 */
export function timeKeyWords(hour: number, minute: number, en: boolean): string[] {
  const [a, b] = timeWords(hour, minute, en);
  return `${a} ${b}`
    .split(/[ \-']+/)
    .filter(Boolean)
    .map((w) => plain(w).slice(0, 11))
    .filter((w) => w.length >= 3 && !["HEURES", "HEURE", "PAST", "CLOCK"].includes(w))
    .slice(0, 4);
}

export type CrossWord = { x: number; y: number; down: boolean; w: string };
/** chaque mot croise le précédent sur une lettre commune (le sens change) ; sinon, posé en travers sous les autres */
export function crossLayout(words: string[]): CrossWord[] {
  const out: CrossWord[] = [];
  const cells = (c: CrossWord) => [...c.w].map((ch, u) => ({ x: c.down ? c.x : c.x + u, y: c.down ? c.y + u : c.y, ch }));
  for (const w of words) {
    let placed: CrossWord | null = out.length ? null : { x: 0, y: 0, down: false, w };
    for (let j = out.length - 1; j >= 0 && !placed; j--) {
      const p = out[j];
      for (let a = 0; a < p.w.length && !placed; a++)
        for (let b = 0; b < w.length && !placed; b++) {
          if (p.w[a] !== w[b]) continue;
          const c: CrossWord = { down: !p.down, x: p.down ? p.x - b : p.x + a, y: p.down ? p.y + a : p.y - b, w };
          const mine = cells(c);
          const ok = out.every((q) => cells(q).every((o) => mine.every((m) => !(m.x === o.x && m.y === o.y && m.ch !== o.ch))));
          if (ok) placed = c;
        }
    }
    if (!placed) {
      const maxY = Math.max(0, ...out.map((q) => (q.down ? q.y + q.w.length - 1 : q.y)));
      const minX = Math.min(0, ...out.map((q) => q.x));
      placed = { x: minX, y: maxY + 2, down: false, w };
    }
    out.push(placed);
  }
  return out;
}

/** la part de la journée passée, en %, depuis minuit ou 6 h */
export function dayPercent(hour: number, minute: number, fromHour: number) {
  let m = hour * 60 + minute - fromHour * 60;
  if (m < 0) m += 24 * 60;
  return Math.floor((m * 100) / (24 * 60));
}
