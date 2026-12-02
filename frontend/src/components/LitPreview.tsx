// V12.1 (point 5, maquette « Les pages presque vides montrent ce qu'elles changent ») : sur les pages qui n'ont que
// quelques réglages, l'aperçu de l'écran en haut, en direct. Toucher un réglage allume en orange, sur l'aperçu, ce
// qu'il change (« Partir dans 5 min ») ; le couper dit ce qui disparaît (« La ligne « Puis… » disparaît »).
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, View } from "react-native";

import { reduceMotionNow } from "@/src/a11y";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

/** Ce qui est allumé : une phrase, et la hauteur (0 = haut de l'aperçu, 1 = bas) où elle se pose. */
export type Lit = { text: string; y: number; n: number } | null;

/** L'étiquette orange reste 2,6 s, puis s'éteint ; un nouveau toucher la remplace. */
export function useLit() {
  const [lit, setLit] = useState<Lit>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const light = useCallback((text: string, y = 0.5) => {
    if (timer.current) clearTimeout(timer.current);
    setLit((p) => ({ text, y, n: (p?.n ?? 0) + 1 }));
    timer.current = setTimeout(() => setLit(null), 2600);
  }, []);
  return { lit, light };
}

/** L'aperçu dans son cadre en bois, avec l'étiquette orange par-dessus. `transport` : l'écran Transport, quel que soit
 *  le mode affiché en ce moment (pages Informations, Séparation, options de Transport). */
export function LitPreview({ lit, transport = false, testID = "preview-frame", caption = true }: { lit: Lit; transport?: boolean; testID?: string; caption?: boolean }) {
  const m = useMetro();
  const s = useStyles();
  const p = m.profile;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!lit) return void fade.setValue(0);
    fade.setValue(reduceMotionNow() ? 1 : 0.2);
    if (!reduceMotionNow()) Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 8 }).start();
  }, [lit?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = transport && m.v ? { ...m.v, display_mode: "transport" as const } : m.v;
  return (
    <View style={s.wrap}>
      <AfterTransition height={226}>
        <View>
          <WalnutFrame testID={testID}>
            <EinkPreview view={view as any} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
          </WalnutFrame>
          {lit ? (
            <Animated.View
              pointerEvents="none"
              testID={`${testID}-lit`}
              style={[s.chipWrap, { top: `${Math.round(Math.min(0.9, Math.max(0.06, lit.y)) * 100)}%` as any, opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}
            >
              <View style={s.chip}>
                <Text style={s.chipText} numberOfLines={1}>{lit.text}</Text>
              </View>
            </Animated.View>
          ) : null}
        </View>
      </AfterTransition>
      {caption ? <Text style={s.caption}>{t("Aperçu de l’écran : ce que change un réglage s’allume en orange.")}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { marginTop: 16, paddingBottom: 2 },
  chipWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", marginTop: -14 },
  chip: { backgroundColor: "#FFB020", borderRadius: 100, paddingHorizontal: 12, paddingVertical: 5, maxWidth: "88%", shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  chipText: { fontFamily: fonts.semibold, fontSize: 13, color: "#1C1C1E" },
  caption: { marginTop: 10, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
