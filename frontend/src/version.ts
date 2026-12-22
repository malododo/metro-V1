// V14 (DS-01) : un seul nom et un seul numéro, partout. Le numéro est celui de la mise à jour installée (« 13.6.22 ») ; là
// où l'appli n'en reçoit pas (site, développement : 1.0.0 dans app.json), celui du journal des versions.
import Constants from "expo-constants";

import { CHANGELOG } from "@/src/changelog";

export const INTERFACE_NAME = "Quai";
export const APP_NAME = `OptiGo ${INTERFACE_NAME}`;
const raw = process.env.EXPO_PUBLIC_WEB_VERSION || Constants.expoConfig?.version; // V14 (SITE-01) : le navigateur a le numéro de la version publiée
export const VERSION: string = raw && raw !== "1.0.0" ? raw : (CHANGELOG[0]?.version ?? "14.0");
