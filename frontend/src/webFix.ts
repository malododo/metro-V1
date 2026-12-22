// V14 (SITE-04) : aucun bouton mort dans le navigateur. « Partager » là où le navigateur ne sait pas partager (Firefox et
// Chrome sur ordinateur) : le texte est copié, et on le dit. « Ouvrir les réglages » : une page web n'ouvre pas les réglages
// de l'appareil ; on dit où aller. Chargé une fois, au démarrage (app/_layout.tsx).
import { Linking } from "react-native";

import { iosAlert } from "@/src/components/Dialog";
import { t } from "@/src/i18n";
import { isWeb } from "@/src/web";

if (isWeb && typeof navigator !== "undefined") {
  if (!navigator.share) {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d: { title?: string; text?: string; url?: string }) => {
        const parts = [d.text, d.url && !d.text?.includes(d.url) ? d.url : ""].filter(Boolean);
        await navigator.clipboard.writeText(parts.join("\n") || d.title || "");
        iosAlert(t("Copié"), t("Le lien est prêt à être collé dans un message."));
      },
    });
  }
  (Linking as any).openSettings = async () => iosAlert(t("Dans les réglages du navigateur"), t("Touchez l’icône à gauche de l’adresse, puis autorisez OptiGo."));
}
