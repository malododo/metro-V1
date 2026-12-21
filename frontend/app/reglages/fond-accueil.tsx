// Réglages › Apparence › Fond de l'accueil. V14 (maquette « le plan de métro en fond du bleu », validée le 15/12) :
// l'aperçu du haut de l'accueil, qui change tout de suite ; la pilule Cercle · Plan de métro ; pour le plan : la Ville
// (celle de chez soi, ou une autre), « Mes lignes en avant », et l'Intensité (Discrète · Marquée).
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { api, homeAddress } from "@/src/api";
import { ArcBand } from "@/src/components/ArcBand";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Segmented } from "@/src/components/ui";
import { planPaths, setHomeBg, useHomeBg, useHomePlan } from "@/src/homeBg";
import { t, useLang } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export default function HomeBackground() {
  const s = useStyles();
  const { colors } = useTheme();
  useLang();
  const bg = useHomeBg();
  const { device, v } = useMetro();
  const { width } = useWindowDimensions();
  const [cities, setCities] = useState(false);
  const plan = useHomePlan(homeAddress(device), bg.net, true);
  const nets = useQuery({ queryKey: ["map-networks"], queryFn: () => api<{ networks: { id: string; city: string }[] }>("/map/networks"), staleTime: 24 * 3600000, enabled: cities });
  const codes = useMemo(() => [...new Set(((v?.transit ?? []) as any[]).map((e) => e.line?.code).filter(Boolean).map(String))].slice(0, 6), [v?.transit]);
  const W = width - 32;
  const H = 214;
  const draw = useMemo(() => {
    if (bg.mode !== "plan") return null;
    const p = planPaths(plan.data, W, H + 60, new Set(bg.mine ? codes : []));
    return p ? { ...p, alpha: bg.intensity === "marquee" ? 0.24 : 0.14, strongAlpha: bg.intensity === "marquee" ? 0.55 : 0.4 } : null;
  }, [bg.mode, bg.mine, bg.intensity, plan.data, W, codes]);
  const cityLabel = bg.net ? (nets.data?.networks.find((n) => n.id === bg.net)?.city ?? plan.data?.city ?? bg.net) : (plan.data?.city ?? t("Chez moi"));
  const noPlan = bg.mode === "plan" && plan.isFetched && !plan.data?.lines?.length;

  return (
    <SubPage title="Fond de l’accueil" back="Apparence" testID="settings-home-bg">
      {/* l'aperçu : le haut de l'accueil Mes transports, avec le fond choisi */}
      <View style={[s.preview, { width: W, height: H }]} testID="home-bg-preview">
        <ArcBand
          id="qh-band-preview"
          width={W}
          height={H + 60}
          top={mixHex(colors.brandPrimary, ink.white, 0.2)}
          bottom={mixHex(colors.brandPrimary, ink.black, 0.1)}
          glow={{ cx: W - 30, cy: 50, r: 150, color: "rgba(255,255,255,0.07)" }}
          plan={draw}
        />
        <Text style={[s.pTitle, { color: colors.onBrandPrimary }]}>{t("Mes transports")}</Text>
        <Text style={[s.pSub, { color: colors.onBrandPrimary }]}>{t("Où allez-vous ?")}</Text>
        <View style={s.pSearch}>
          <Lucide name="search" size={17} color={colors.brandPrimary} />
          <Text style={s.pSearchText}>{t("Une adresse, une station…")}</Text>
        </View>
      </View>

      <View style={{ marginTop: 18 }}>
        <Segmented
          testID="home-bg-mode"
          value={bg.mode}
          onChange={(m) => setHomeBg({ mode: m })}
          options={[
            { value: "cercle", label: t("Cercle") },
            { value: "plan", label: t("Plan de métro") },
          ]}
        />
      </View>

      {bg.mode === "plan" ? (
        <>
          <Group title="Le plan" footer={noPlan ? "Pas encore de plan de métro ou de tram pour cette ville : l’accueil garde le cercle." : "La ville suit chez toi ; tu peux en choisir une autre. Tes lignes ressortent un peu plus que les autres."}>
            <Row testID="home-bg-city" icon="globe" tint={TINT.teal} label="Ville" value={cityLabel} onPress={() => setCities(true)} />
            <ToggleRow testID="home-bg-mine" icon="star" tint={TINT.orange} label="Mes lignes en avant" value={bg.mine} onChange={(x) => setHomeBg({ mine: x })} />
          </Group>
          <Text style={s.head}>{t("Intensité")}</Text>
          <Segmented
            testID="home-bg-intensity"
            value={bg.intensity}
            onChange={(x) => setHomeBg({ intensity: x })}
            options={[
              { value: "discrete", label: t("Discrète") },
              { value: "marquee", label: t("Marquée") },
            ]}
          />
        </>
      ) : null}

      <Sheet visible={cities} title={t("Ville du plan")} onClose={() => setCities(false)} grouped testID="home-bg-cities">
        <ScrollView style={{ maxHeight: 460 }}>
          <Group>
            {[{ id: "", city: t("Chez moi") }, ...(nets.data?.networks ?? [])].map((n) => (
              <Pressable key={n.id || "auto"} testID={`home-bg-city-${n.id || "auto"}`} onPress={() => (setHomeBg({ net: n.id || null }), setCities(false))} style={s.cityRow}>
                <Text style={s.cityText}>{n.city}</Text>
                {(bg.net ?? "") === n.id ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
              </Pressable>
            ))}
          </Group>
        </ScrollView>
      </Sheet>
    </SubPage>
  );
}

// le même dégradé que le bandeau de l'accueil (app/dashboard.tsx)
function mixHex(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("");
}

const useStyles = makeStyles((c) => ({
  preview: { alignSelf: "center", marginTop: 14, borderRadius: radii.card, overflow: "hidden", paddingHorizontal: 16, paddingTop: 22 },
  pTitle: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.5 },
  pSub: { fontFamily: fonts.bold, fontSize: fs.title, marginTop: 18, letterSpacing: -0.3 },
  pSearch: { marginTop: 14, height: 44, borderRadius: radii.round, backgroundColor: ink.white, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14 },
  pSearchText: { fontFamily: fonts.regular, fontSize: fs.body, color: ink.gray },
  head: { paddingHorizontal: 16, paddingBottom: 7, marginTop: 24, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  cityRow: { flexDirection: "row", alignItems: "center", minHeight: 50, paddingHorizontal: 16, gap: 10 },
  cityText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
}));
