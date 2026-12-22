// V14 (SITE-03, maquette 4B choisie le 22/12) : garder OptiGo sur l'écran d'accueil de l'iPhone. Une feuille en bas, par-dessus
// l'appli, montrée une seule fois, seulement sur iPhone et seulement si OptiGo n'y est pas déjà. Elle revient quand on la
// demande : la ligne « iPhone » du site (?iphone=1), ou « Prévenir » (les alertes en ont besoin, SITE-04).
import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { tourPending } from "@/src/components/HomeTour";
import { Group, Row, TINT } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { isIosWeb, isStandalone } from "@/src/ios";
import { fonts, fs, makeStyles, radii, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { quiet } from "@/src/quiet";

const KEY = "ios_guide_v14";
let show: ((why: "alerts" | "asked") => void) | null = null;
let pending: "alerts" | "asked" | null = null;
/** Montre le guide maintenant. */
export function openIosGuide(why: "alerts" | "asked" = "asked") {
  if (show) show(why);
  else pending = why;
}

export function IosGuide({ ready }: { ready: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [why, setWhy] = useState<"once" | "alerts" | "asked" | null>(null);
  const here = isIosWeb() && !isStandalone();
  useEffect(() => {
    if (!here) return;
    show = setWhy;
    if (pending) (setWhy(pending), (pending = null));
    else if (/[?&]iphone=1/.test(window.location.search)) setWhy("asked"); // la ligne « iPhone » du site
    return () => void (show = null);
  }, [here]);
  useEffect(() => {
    if (!here || !ready) return;
    let h: any;
    storage.getItem(KEY, "").then(async (v) => {
      if (String(v) === "1" || (await tourPending())) return; // pas par-dessus la présentation : la prochaine fois
      h = setTimeout(() => setWhy((w) => w ?? "once"), 1200);
    }).catch(quiet("iosGuide"));
    return () => clearTimeout(h);
  }, [here, ready]);
  if (!here) return null;
  const close = () => {
    setWhy(null);
    storage.setItem(KEY, "1").catch(quiet("iosGuide"));
  };
  return (
    <Sheet visible={why != null} title={t("Garder OptiGo sur l’écran d’accueil")} onClose={close} testID="ios-guide" grouped>
      <Text style={s.lead}>{t(why === "alerts" ? "L’iPhone n’accepte les alertes que d’une appli gardée sur l’écran d’accueil. Ouvrez-la ensuite depuis là." : "Il s’ouvre en plein écran, comme une appli. Rien à installer.")}</Text>
      <Group>
        <Row icon="share" tint={TINT.blue} label={`1. ${t("Touchez Partager")}`} chevron={false} />
        <Row icon="square-plus" tint={TINT.gray} label={`2. ${t("Sur l’écran d’accueil")}`} chevron={false} />
        <Row icon="check" tint={TINT.green} label={`3. ${t("Touchez Ajouter")}`} chevron={false} />
      </Group>
      <PressableScale testID="ios-guide-later" onPress={close} scaleTo={0.98} style={[s.btn, { backgroundColor: colors.brandHalo }]}>
        <Text style={[s.btnText, { color: colors.brandPrimary }]}>{t("Plus tard")}</Text>
      </PressableScale>
      <View style={{ height: 6 }} />
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, marginBottom: -14 },
  btn: { height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginTop: 18 },
  btnText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
