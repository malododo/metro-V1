// Sur iPhone (8.0) : l'appli Android ne s'installe pas, mais l'appli web, si. Dans Safari, un petit bandeau montre
// comment la poser sur l'écran d'accueil (Partager › Sur l'écran d'accueil) ; elle s'ouvre alors en plein écran,
// comme une appli. Le bandeau disparaît une fois installée, ou quand on le ferme.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { storage } from "@/src/utils/storage";

export function isIosWeb() {
  if (Platform.OS !== "web" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && (navigator as any).maxTouchPoints > 1);
}
export function isStandalone() {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  return !!(navigator as any).standalone || window.matchMedia?.("(display-mode: standalone)")?.matches;
}

export function InstallHint() {
  const s = useStyles();
  const { colors } = useTheme();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!isIosWeb() || isStandalone()) return;
    storage.getItem("install_hint_closed", "").then((v) => setShow(String(v) !== "1")).catch(() => setShow(true));
  }, []);
  if (!show) return null;
  return (
    <View style={[s.box, { backgroundColor: colors.surface }]} testID="install-hint">
      <View style={[s.icon, { backgroundColor: colors.brandPrimary }]}>
        <Lucide name="smartphone" size={20} color={colors.onBrandPrimary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.title}>{t("Installez l’appli sur votre iPhone")}</Text>
        <Text style={s.text}>
          {t("Touchez")} <Lucide name="share" size={14} color={colors.brandPrimary} /> {t("puis « Sur l’écran d’accueil ». Elle s’ouvrira en plein écran.")}
        </Text>
      </View>
      <Pressable
        hitSlop={10}
        onPress={() => {
          setShow(false);
          storage.setItem("install_hint_closed", "1").catch(() => undefined);
        }}
      >
        <Lucide name="x" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.card, padding: 14, marginBottom: 12 },
  icon: { width: 38, height: 38, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
