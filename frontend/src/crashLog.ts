// V10, point 4 — un plantage de l'appli, tel qu'il est gardé dans le téléphone puis envoyé au serveur (calcul pur, testé
// dans scripts/test-bugs.mjs). Rien de personnel : le message d'erreur et le haut de la pile d'appels passent par scrub(),
// la page est le chemin sans ses paramètres (« /lieu », jamais l'adresse), plus la version et le système.
// `clean` : src/scrub.ts, passé par src/crash.ts (ce fichier n'importe rien, pour être testé seul avec Node).

export type CrashKind = "render" | "global" | "fatal";
export type Crash = { at: number; kind: CrashKind; msg: string; stack: string; where: string; version: string; os: string; count: number };

export const CRASH_MAX = 20; // gardés dans le téléphone au plus (les plus récents)
const MSG_MAX = 300;
const STACK_LINES = 12;
const STACK_MAX = 2000;

export function makeCrash(err: unknown, kind: CrashKind, where: string, version: string, os: string, now: number, clean: (s: string) => string): Crash {
  const e = err as { name?: unknown; message?: unknown; stack?: unknown } | null;
  const name = typeof e?.name === "string" && e.name !== "Error" ? `${e.name}: ` : "";
  const raw = typeof e?.message === "string" ? e.message : typeof err === "string" ? err : String(err);
  const stack = typeof e?.stack === "string" ? e.stack.split("\n").slice(0, STACK_LINES).join("\n") : "";
  return {
    at: now,
    kind,
    msg: clean(name + raw).slice(0, MSG_MAX),
    stack: clean(stack).slice(0, STACK_MAX),
    where: (where || "").split("?")[0].split("#")[0].slice(0, 80),
    version: (version || "?").slice(0, 20),
    os: (os || "?").slice(0, 20),
    count: 1,
  };
}

// Le même plantage répété (même message, même page, moins d'une heure après) est compté, pas ajouté encore une fois
export function pushCrash(list: Crash[], c: Crash): Crash[] {
  const same = list.findIndex((x) => x.msg === c.msg && x.where === c.where && x.kind === c.kind && c.at - x.at < 3600_000);
  const out = list.slice();
  if (same >= 0) out[same] = { ...out[same], at: c.at, count: Math.min(9999, out[same].count + 1) };
  else out.push(c);
  return out.slice(-CRASH_MAX);
}
