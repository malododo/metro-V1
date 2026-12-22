// V14 (SITE-02, 22/12, Malo : « les mêmes réglages sur le site que dans l'appli ») : le petit fil entre les réglages gardés
// sur l'appareil et leur copie dans le compte (src/prefsSync.ts). Sans aucune dépendance : tout le monde peut l'importer.
const reloads = new Map<string, () => void>();
let onWrite: ((key: string) => void) | null = null;

/** Un module dit comment relire ses réglages quand le compte en apporte d'autres. */
export function onPrefs(keys: string[], reload: () => void) {
  keys.forEach((k) => reloads.set(k, reload));
}
/** Chaque écriture sur l'appareil passe ici (src/utils/storage). */
export const wrote = (key: string) => onWrite?.(key);
export const listenWrites = (f: (key: string) => void) => {
  onWrite = f;
};
export function reloadPrefs(keys: string[]) {
  new Set(keys.map((k) => reloads.get(k))).forEach((f) => f?.());
}
