// V14 (STAB-01) : les erreurs qu'on laisse passer exprès (une demande réseau ratée, un réglage non écrit…) ne sont plus
// avalées sans trace : chacune est comptée par endroit. Calcul pur (aucun import), testé dans scripts/test-bugs.mjs.

export type QuietEntry = { where: string; n: number; sent: number; msg: string; at: number };

export const QUIET_MAX = 60; // endroits gardés au plus (les plus récents)
const MSG_MAX = 200;

export function quietMsg(err: unknown): string {
  const e = err as { name?: unknown; message?: unknown } | null;
  const raw = typeof e?.message === "string" ? e.message : typeof err === "string" ? err : String(err);
  const name = typeof e?.name === "string" && e.name !== "Error" ? `${e.name}: ` : "";
  return (name + raw).slice(0, MSG_MAX);
}

/** Une erreur de plus à cet endroit : son compte monte, son dernier message est gardé. */
export function bumpQuiet(list: QuietEntry[], where: string, msg: string, now: number): QuietEntry[] {
  const i = list.findIndex((x) => x.where === where);
  const out = list.slice();
  if (i >= 0) out[i] = { ...out[i], n: Math.min(999999, out[i].n + 1), msg, at: now };
  else out.push({ where, n: 1, sent: 0, msg, at: now });
  return out.sort((a, b) => b.at - a.at).slice(0, QUIET_MAX);
}

/** Ce qui n'a pas encore été envoyé : un rapport par endroit, avec le nombre d'erreurs depuis le dernier envoi. */
export function quietToSend(list: QuietEntry[]): { where: string; msg: string; count: number }[] {
  return list.filter((x) => x.n > x.sent).map((x) => ({ where: x.where, msg: x.msg, count: x.n - x.sent }));
}

/** Après un envoi réussi : ces comptes sont notés comme envoyés. */
export function quietMarkSent(list: QuietEntry[], sent: { where: string; count: number }[]): QuietEntry[] {
  return list.map((x) => {
    const s = sent.find((y) => y.where === x.where);
    return s ? { ...x, sent: Math.min(x.n, x.sent + s.count) } : x;
  });
}
