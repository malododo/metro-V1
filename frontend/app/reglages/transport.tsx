// Réglages › Transport : à quoi ressemble l'écran des départs.
// 1. Un style (Paris épuré, Tableau, Londres, Gare, Sur mesure) : une ligne, qui ouvre une liste de petites images.
// 2. Seulement les options de ce style (nombre de transports, ce qu'il y a à droite, fond…).
// 3. « Mes départs » (lieux et lignes) a sa propre page : on ne mélange plus l'allure de l'écran et les trajets.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { api, BoardStyle, SCREEN_PRESETS, Widget } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { StyleArt } from "@/src/components/StyleArt";
import { stopRows } from "@/src/components/StopsCard";
import { PressableScale, Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

type StyleKey = BoardStyle | "custom";
const STYLES: { key: StyleKey; label: string; sub: string; icon: string; tint: string }[] = [
  { key: "epure", label: "Paris épuré", sub: "Grandes minutes, l’heure et la météo en bas", icon: "square", tint: TINT.blue },
  { key: "tableau", label: "Tableau", sub: "Une ligne par départ, minutes en colonne", icon: "rows-3", tint: TINT.gray },
  { key: "londres", label: "Londres", sub: "Matrice lumineuse, fond noir ou blanc", icon: "grip", tint: TINT.orange },
  { key: "gare", label: "Gare", sub: "Les trains au départ d’une grande gare", icon: "train-front", tint: TINT.indigo },
  // 10.0 : les thèmes
  { key: "quai", label: "Quai", sub: "Bandeau noir et majuscules, comme un panneau de quai", icon: "panel-top", tint: TINT.gray },
  { key: "magazine", label: "Magazine", sub: "En serif, des phrases plutôt que des cases", icon: "newspaper", tint: TINT.red },
  { key: "minimal", label: "Minimal", sub: "Beaucoup de blanc, une ligne d’info", icon: "minus", tint: TINT.teal },
  { key: "gros", label: "Gros texte", sub: "L’heure et le prochain départ, énormes", icon: "a-large-small", tint: TINT.orange },
  { key: "custom", label: "Sur mesure", sub: "Vos cases, où vous voulez", icon: "layout-grid", tint: TINT.purple },
];
type Beside = "rien" | "agenda" | "anniv" | "journee";
const BESIDE: MenuOption<Beside>[] = [
  { value: "rien", label: "Rien", sub: "Les départs prennent toute la largeur" },
  { value: "agenda", label: "L’agenda", sub: "Les rendez-vous du jour et des suivants" },
  { value: "anniv", label: "Les anniversaires", sub: "Le prochain en grand" },
  { value: "journee", label: "Agenda et anniversaires", sub: "L’un au-dessus de l’autre" },
];
const BESIDE_SHORT: Record<Beside, string> = { rien: "Rien", agenda: "Agenda", anniv: "Anniversaires", journee: "Les deux" };
const BESIDE_PRESET: Record<Exclude<Beside, "rien">, string> = { agenda: "departs_agenda", anniv: "departs_anniv", journee: "journee" };

// Une carte de la galerie des styles : un dessin qui donne l'esprit du style, son nom, une ligne
function StyleCard({ k, label, sub, on, onPress, w }: { k: StyleKey; label: string; sub: string; on: boolean; onPress: () => void; w: number }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  return (
    <PressableScale testID={`style-${k}`} onPress={onPress} scaleTo={0.97} style={{ width: w }}>
      <View style={[s.art, { borderColor: on ? colors.brandPrimary : "transparent" }]}>
        <StyleArt k={k} width={w - 6} dark={scheme === "dark"} />
        {on ? (
          <View style={[s.artCheck, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="check" size={13} color="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <Text style={[s.artLabel, on && { color: colors.brandPrimary }]} numberOfLines={1}>{t(label)}</Text>
      <Text style={s.artSub} numberOfLines={2}>{t(sub)}</Text>
    </PressableScale>
  );
}

export default function TransportSettings() {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const p = m.profile;
  const t0 = p?.toggles;
  const rows = stopRows(p).length;

  // Où en est l'écran ? Les dispositions « départs + agenda / anniversaires » restent du style épuré
  const types = (p?.widgets ?? []).map((w: Widget) => w.type).sort().join(",");
  const beside: Beside | null = !m.custom
    ? "rien"
    : types === "agenda,clock,transit,weather"
      ? "agenda"
      : types === "birthday,clock,transit,weather"
        ? "anniv"
        : types === "agenda,birthday,clock,transit,weather"
          ? "journee"
          : null;
  const style: StyleKey = m.custom && beside === null ? "custom" : ((m.device?.transport_style ?? "epure") as BoardStyle);
  const transitW = (p?.widgets ?? []).find((w: Widget) => w.type === "transit");
  const count = beside && beside !== "rien" ? Number(transitW?.settings?.count ?? 2) : m.count;
  const maxCount = beside && beside !== "rien" ? 2 : 4;

  const toTransport = () => {
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };
  const applyStyle = (k: StyleKey) => {
    if (k === "custom") return router.push("/screen-editor");
    const go = () => {
      m.patchDevice({ transport_style: k }, { transport_style: k });
      if (m.custom && !(k === "epure" && beside && beside !== "rien")) m.patchProfile({ widgets: null, transport_count: Math.min(4, Math.max(1, m.count)) });
      toTransport();
      if (k === "gare" && !m.device?.gare) setGareSheet(true);
    };
    if (style === "custom")
      return iosAlert("Quitter l’écran sur mesure ?", "L’écran reprend ce style ; vos cases sur mesure sont remplacées.", [
        { text: "Annuler", style: "cancel" },
        { text: "Changer", style: "destructive", onPress: go },
      ]);
    go();
  };
  const setCount = (n: number) => {
    if (beside && beside !== "rien" && p?.widgets) {
      m.patchProfile({ widgets: p.widgets.map((w: Widget) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: n } } : w)) });
    } else m.patchProfile({ transport_count: n, widgets: null });
    toTransport();
  };
  const setBeside = (b: Beside) => {
    if (b === "rien") m.patchProfile({ widgets: null, transport_count: Math.min(4, Math.max(1, m.count)) });
    else {
      const ws = SCREEN_PRESETS.find((x) => x.id === BESIDE_PRESET[b])!.widgets().map((w) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: Math.max(1, Math.min(2, m.count)) } } : w));
      m.patchProfile({ widgets: ws });
      if (m.device?.transport_style !== "epure") m.patchDevice({ transport_style: "epure" }, { transport_style: "epure" });
    }
    toTransport();
  };

  const [gareSheet, setGareSheet] = useState(false);
  const [styleSheet, setStyleSheet] = useState(false);
  const [gridW, setGridW] = useState(0);
  const { width: winW } = useWindowDimensions();
  const [q, setQ] = useState("");
  const gares = useQuery({
    queryKey: ["gares", q.trim()],
    enabled: gareSheet,
    queryFn: () => api<{ gares: { id: string; name: string }[]; realtime: boolean }>(`/gares?q=${encodeURIComponent(q.trim())}`),
    staleTime: 3600000,
  });
  const cur = STYLES.find((x) => x.key === style)!;
  const counts = ["1", "2", "3", "4"].slice(0, maxCount);

  return (
    <SubPage title="Transport" testID="settings-transport" lead="Comment l’objet montre vos départs : le style de l’écran, ses cases et vos lignes.">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v ? { ...m.v, display_mode: "transport" } : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
        </AfterTransition>
      </View>

      <Group title="Style de l’écran" footer={cur.sub}>
        <Row testID="transport-style-row" icon={cur.icon} tint={cur.tint} label="Style" value={cur.label} onPress={() => setStyleSheet(true)} />
      </Group>

      <Group title={`${t("Options")} · ${t(cur.label)}`}>
        {style !== "custom" && style !== "gare" && style !== "gros" ? (
          <View style={s.countRow}>
            <Text style={s.countLabel}>{t("Lignes à l’écran")}</Text>
            <Segmented testID="transport-count" value={String(Math.min(count, maxCount))} onChange={(v) => setCount(Number(v))} options={counts.map((c) => ({ value: c, label: c }))} />
          </View>
        ) : null}
        {style !== "custom" && style !== "gare" && style !== "gros" && count > rows && rows > 0 ? (
          <Row icon="info" tint={TINT.gray} label={`Ajoutez ${count - rows} ligne${count - rows > 1 ? "s" : ""} pour en voir ${count}`} chevron={false} onPress={() => router.push("/departs")} />
        ) : null}
        {style === "epure" ? (
          <MenuRow testID="transport-beside" icon="columns-2" tint={TINT.pink} label="À droite" value={beside ?? "rien"} valueLabel={BESIDE_SHORT[beside ?? "rien"]} options={BESIDE} onChange={setBeside} />
        ) : null}
        {style === "londres" ? (
          <ToggleRow icon="sun" tint={TINT.yellow} label="Fond blanc" value={!!m.device?.london_light} onChange={(x) => m.patchDevice({ london_light: x }, { london_light: x })} testID="toggle-london-light" />
        ) : null}
        {style === "gare" ? (
          <Row testID="transport-gare" icon="train-front" tint={TINT.indigo} label="Gare" value={m.device?.gare?.name ?? "Choisir"} onPress={() => setGareSheet(true)} />
        ) : null}
        {style === "custom" ? (
          <Row testID="transport-edit-layout" icon="layout-grid" tint={TINT.blue} label="Modifier les cases" sub="Glisser, agrandir, ajouter, retirer" onPress={() => router.push("/screen-editor")} />
        ) : null}
        {style !== "londres" ? (
          <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={!!m.device?.transport_dark} onChange={(x) => m.patchDevice({ transport_dark: x }, { transport_dark: x })} testID="toggle-transport-dark" />
        ) : null}
        {style === "epure" && beside === "rien" ? (
          <ToggleRow
            icon="panel-bottom"
            tint={TINT.gray}
            label="Heure et météo en bas"
            value={!!t0?.time && !!t0?.weather}
            onChange={(x) => p && m.patchProfile({ toggles: { ...p.toggles, time: x, weather: x } })}
            testID="toggle-footer"
          />
        ) : null}
      </Group>
      {style === "gare" ? <Text style={s.note}>{t("Gares suisses : horaires réels. Gares françaises : réels avec la clé SNCF du serveur, sinon marqués « démo ».")}</Text> : null}

      <Group title="Mes départs">
        <Row
          testID="transport-departures"
          icon="map-pin"
          tint={TINT.teal}
          label="Lieux et lignes"
          sub={rows ? `${rows} ligne${rows > 1 ? "s" : ""}${p?.station?.name ? ` · ${p.station.name}` : ""}` : "À choisir"}
          onPress={() => router.push("/departs")}
        />
      </Group>

      <Group title="Informations">
        <ToggleRow icon="footprints" tint={TINT.purple} label="Temps de marche" sub="« Partir dans… » sous les minutes" value={!!t0?.walking} onChange={(x) => m.setToggle("walking", x)} testID="toggle-walking" />
        <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
        <ToggleRow icon="radio" tint={TINT.green} label="Direct ou prévu" sub="Après « min » : un signal si la minute est en direct, « prévu » sinon" value={t0?.live !== false} onChange={(x) => m.setToggle("live", x)} testID="toggle-live" />
        <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" sub="« Pluie vers 17h » à côté de la météo" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
      </Group>

      <Sheet visible={styleSheet} title="Style de l’écran" onClose={() => setStyleSheet(false)} testID="style-sheet">
        <View style={s.artGrid} onLayout={(e) => setGridW(Math.floor(e.nativeEvent.layout.width))}>
          {STYLES.map((x) => (
            <StyleCard
              key={x.key}
              w={Math.floor(((gridW || Math.min(winW, 520) - 40) - 12) / 2)}
              k={x.key}
              label={x.label}
              sub={x.sub}
              on={x.key === style}
              onPress={() => {
                setStyleSheet(false);
                if (x.key === style && x.key !== "custom") return;
                setTimeout(() => applyStyle(x.key), 250); // après la fermeture de la feuille
              }}
            />
          ))}
        </View>
      </Sheet>
      <Sheet visible={gareSheet} title="Choisir une gare" onClose={() => setGareSheet(false)} testID="gare-sheet">
        <View style={{ gap: 12 }}>
          <TextInput testID="gare-search" value={q} onChangeText={setQ} placeholder="Paris, Lyon, Lausanne…" placeholderTextColor={colors.muted} style={s.search} />
          <Group>
            {(gares.data?.gares ?? []).map((gr) => (
              <Row
                key={gr.id}
                testID={`gare-${gr.id}`}
                icon={gr.id.startsWith("ch:") ? "mountain-snow" : "train-front"}
                tint={TINT.indigo}
                label={gr.name}
                chevron={false}
                right={m.device?.gare?.id === gr.id ? <Text style={{ color: colors.brandPrimary, fontFamily: fonts.semibold }}>✓</Text> : undefined}
                onPress={() => {
                  m.patchDevice({ gare: gr, transport_style: "gare" }, { gare: gr, transport_style: "gare" });
                  if (m.custom) m.patchProfile({ widgets: null });
                  toTransport();
                  setGareSheet(false);
                }}
              />
            ))}
          </Group>
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  thumb: { borderRadius: 8, overflow: "hidden" },
  artGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12, rowGap: 16, paddingBottom: 4 },
  art: { borderRadius: 16, borderWidth: 3, overflow: "hidden" },
  artCheck: { position: "absolute", right: 7, top: 7, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  artLabel: { fontFamily: fonts.semibold, fontSize: 15.5, color: c.onSurface, marginTop: 7 },
  artSub: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted, marginTop: 1 },
  styleRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 8, paddingHorizontal: 2 },
  styleLabel: { fontFamily: fonts.semibold, fontSize: 16.5, color: c.onSurface },
  styleRowSub: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 18, color: c.muted },
  countRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 10 },
  countLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  note: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  search: { height: 46, borderRadius: 12, paddingHorizontal: 14, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
}));
