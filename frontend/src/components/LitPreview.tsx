// V12 (bug B3) : plus de bulle orange sur l'aperçu (elle cachait l'écran et ne servait à rien) : l'aperçu reste et change
// tout de suite ; « lit » est encore donné par les pages mais n'affiche plus rien.
// V12.1 (point 5, maquette « Les pages presque vides montrent ce qu'elles changent ») : sur les pages qui n'ont que
// quelques réglages, l'aperçu de l'écran en haut, en direct. Toucher un réglage allume en orange, sur l'aperçu, ce
// qu'il change (« Partir dans 5 min ») ; le couper dit ce qui disparaît (« La ligne « Puis… » disparaît »).
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition } from "@/src/components/IosList";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { CORNER_PX, ScreenCorners } from "@/src/api";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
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

/** L'aperçu dans son cadre en bois (V12 : sans étiquette orange). `transport` : l'écran Transport, quel que soit
 *  le mode affiché en ce moment (pages Informations, Séparation, options de Transport). */
export function LitPreview({ transport = false, testID = "preview-frame", mapView }: { lit?: Lit; transport?: boolean; testID?: string; caption?: boolean; mapView?: (v: any) => any }) {
  const m = useMetro();
  const s = useStyles();
  const p = m.profile;
  const base = transport && m.v ? { ...m.v, display_mode: "transport" as const } : m.v;
  const view = mapView && base ? mapView(base) : base; // V13 : une page peut montrer un exemple (Séparation : deux cases)
  return (
    <View style={s.wrap}>
      <WalnutFrame testID={testID}>
        <AfterTransition height={0} placeholder={<EmptyScreen dark={!!(view as any)?.transport_dark && transport} />}>
          <EinkPreview view={view as any} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
        </AfterTransition>
      </WalnutFrame>
    </View>
  );
}

/** L'écran vide, à la taille et aux coins exacts de l'aperçu : il tient la place pendant que la page arrive. */
export function EmptyScreen({ dark = false }: { dark?: boolean }) {
  const m = useMetro();
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const radius = Math.max(6, (CORNER_PX[(m.device?.screen_corners ?? "soft") as ScreenCorners] * w) / 800);
  return (
    <View
      onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)}
      style={{ width: "100%", aspectRatio: 800 / 480, borderRadius: radius, backgroundColor: dark ? colors.einkInk : colors.einkBg }}
    />
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { marginTop: 16, paddingBottom: 2 },
  chipWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", marginTop: -14 },
  chip: { backgroundColor: "#FFB020", borderRadius: radii.round, paddingHorizontal: 12, paddingVertical: 5, maxWidth: "88%", shadowColor: ink.black, shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.night },
  caption: { marginTop: 10, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
