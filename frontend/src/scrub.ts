// Efface d'un texte tout ce qui pourrait être personnel ou secret avant qu'il quitte le téléphone : adresses e-mail,
// liens avec paramètres, ce qui ressemble à une clé ou à un jeton, « mot de passe : … », et le code de l'objet.
// Sert à « Signaler un souci » (src/components/ReportSheet.tsx) et aux rapports de plantage (src/crash.ts).
// Calcul pur, testé dans scripts/test-bugs.mjs.
export function scrub(text: string, deviceCode?: string | null): string {
  let out = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[adresse retirée]")
    .replace(/https?:\/\/\S+\?\S+/g, "[lien retiré]")
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g, "[clé retirée]")
    .replace(/(mot de passe|password|token|jeton|secret|api[_ ]?key)\s*[:=]\s*\S+/gi, "$1 : [retiré]");
  if (deviceCode && deviceCode.length >= 4) out = out.split(deviceCode).join("[code de l’objet]");
  return out;
}
