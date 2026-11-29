// Le style de la carte de l'appli (« Plans », clair, détail normal), tel quel, pour le rendu des maquettes
import { mapStyle, DEFAULT_SHOW } from "../metro/frontend/src/map/style.ts";
process.stdout.write(JSON.stringify(mapStyle({ type: "plans", detail: "normal", show: { ...DEFAULT_SHOW, bus: false }, dark: false, lang: "fr" })));
