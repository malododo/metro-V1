import { noteQuiet } from "@/src/quiet";
// V11 (Q06) : la réserve de la carte native sur le téléphone (ce que la page de carte gardait dans son Cache Storage) :
// le réseau entier du lieu, les fichiers d'arrêts de la région et leur index. Des fichiers dans le cache de l'appli ;
// en cas de souci (module absent, disque plein), on fait simplement sans réserve.
let FS: any = null;
try {
  FS = require("expo-file-system");
} catch {
  FS = null;
}

const nameOf = (key: string) => "qhmap-" + key.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-150) + ".json";

function file(key: string): any | null {
  try {
    if (!FS?.File || !FS?.Paths) return null;
    return new FS.File(FS.Paths.cache, nameOf(key));
  } catch {
    return null;
  }
}

export async function diskGet(key: string): Promise<string | null> {
  try {
    const f = file(key);
    if (!f || !f.exists) return null;
    return await f.text();
  } catch {
    return null;
  }
}

export function diskPut(key: string, text: string) {
  try {
    const f = file(key);
    if (!f) return;
    if (f.exists) f.delete();
    f.create();
    f.write(text);
  } catch {
    // pas de réserve : ce n'est pas grave
  }
}

export function diskDelete(key: string) {
  try {
    const f = file(key);
    if (f?.exists) f.delete();
  } catch (err) { noteQuiet("diskCache:diskDelete", err); }
}
