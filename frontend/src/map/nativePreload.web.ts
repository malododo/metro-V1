// V11 (Q06) : sur le web, pas de carte native : le préchargement reste celui de la page (src/map/preload.ts).
export function nativePreload(_o: { api: string; lat: number; lon: number; wifiOnly: boolean }, _post: (m: any) => void) {
  return { send(_m: { type: string }) {} };
}
