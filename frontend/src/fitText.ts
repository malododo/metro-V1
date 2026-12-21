// V14 (UX-09) : un texte de tuile qui ne tient pas est raccourci par l'appli, jamais coupé au milieu d'un mot par « … ».
// La largeur est estimée d'après les lettres (police de l'appli) ; le composant (src/components/FitText.tsx) laisse encore
// le texte rétrécir un peu avant de le raccourcir. Fonctions pures, testées par scripts/test-fit.mjs.
const NARROW = "iljtfrI.,:;'’!|()[]·-1 ";
const WIDE = "mwMWGOQÉÈÊ@%œæ";
/** La largeur d'un texte, en points, à cette taille (un peu large : mieux vaut raccourcir que couper). */
export function textWidth(s: string, size: number): number {
  let em = 0;
  for (const ch of s) em += WIDE.includes(ch) ? 0.88 : NARROW.includes(ch) ? 0.34 : /[A-ZÀ-Ý]/.test(ch) ? 0.7 : /[\u2E80-\uFFEF]/.test(ch) ? 1 : 0.58;
  return em * size;
}
// ce qui ne finit jamais un texte raccourci : un séparateur, un petit mot, un nombre sans son unité
const DANGLING = /((^|\s+)(de|du|des|d['’]|la|le|les|l['’]|et|à|au|aux|en|sur|dans|encore|\d+))+$|[\s·,:;–—\-→]+$/i;
/** Le texte entier, sinon une forme courte prévue, sinon les premiers mots entiers qui tiennent. */
export function fitText(full: string, width: number, size: number, short: string[] = []): string {
  if (!(width > 0)) return full;
  for (const o of [full, ...short]) if (textWidth(o, size) <= width) return o;
  let words = (short[short.length - 1] ?? full).split(/\s+/);
  while (words.length > 1) {
    words = words.slice(0, -1);
    let s = words.join(" ");
    for (let p = ""; p !== s; ) (p = s), (s = s.replace(DANGLING, ""));
    if (s && textWidth(s, size) <= width) return s;
  }
  // un seul mot, trop long : il rétrécira encore (fitScale) ; un très long nom composé perd ses derniers morceaux
  let one = short[short.length - 1] ?? (words[0].replace(DANGLING, "") ? words[0] : full);
  while (one.includes("-") && textWidth(one, size * 0.75) > width) one = one.slice(0, one.lastIndexOf("-"));
  return one;
}
/** Jusqu'où rétrécir pour qu'un mot seul, trop long, ne soit jamais coupé. */
export function fitScale(s: string, width: number, size: number, min: number): number {
  return width > 0 ? Math.max(0.5, Math.min(min, (width * 0.9) / textWidth(s, size))) : min;
}
