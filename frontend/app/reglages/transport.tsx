// Réglages › Transport : à quoi ressemble l'écran des départs.
// 1. Un style, choisi d'après son image (Paris épuré, Tableau, Londres, Gare, Sur mesure).
// 2. Seulement les options de ce style (nombre de transports, ce qu'il y a à droite, fond…).
// 3. « Mes départs » (lieux et lignes) a sa propre page : on ne mélange plus l'allure de l'écran et les trajets.
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { api, BoardStyle, SCREEN_PRESETS, Widget } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { stopRows } from "@/src/components/StopsCard";
import { PressableScale, Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

type StyleKey = BoardStyle | "custom";
const STYLES: { key: StyleKey; label: string; sub: string }[] = [
  { key: "epure", label: "Paris épuré", sub: "Grandes minutes, l’heure et la météo en bas" },
  { key: "tableau", label: "Tableau", sub: "Une ligne par départ, minutes en colonne" },
  { key: "londres", label: "Londres", sub: "Matrice lumineuse, fond noir ou blanc" },
  { key: "gare", label: "Gare", sub: "Les trains au départ d’une grande gare" },
  { key: "custom", label: "Sur mesure", sub: "Vos cases, où vous voulez" },
];
type Beside = "rien" | "agenda" | "anniv" | "journee";
const BESIDE: MenuOption<Beside>[] = [
  { value: "rien", label: "Rien", sub: "Les départs prennent toute la largeur" },
  { value: "agenda", label: "L’agenda", sub: "Les rendez-vous du jour et des suivants" },
  { value: "anniv", label: "Les anniversaires", sub: "Le prochain en grand" },
  { value: "journee", label: "Agenda et anniversaires", sub: "L’un au-dessus de l’autre" },
];
const BESIDE_PRESET: Record<Exclude<Beside, "rien">, string> = { agenda: "departs_agenda", anniv: "departs_anniv", journee: "journee" };

// Petite image de chaque style (pas besoin de lire pour choisir)
function Thumb({ k, on }: { k: StyleKey; on: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ink = "#111111";
  const paper = "#F7F6F2";
  const bar = (w: number | string, h = 3, extra: object = {}) => <View style={[{ width: w as any, height: h, borderRadius: 2, backgroundColor: ink }, extra]} />;
  let body: React.ReactNode;
  if (k === "epure")
    body = (
      <View style={{ flex: 1, padding: 7, gap: 4 }}>
        {bar("55%", 4)}
        <Text style={{ fontFamily: fonts.bold, fontSize: 22, lineHeight: 24, color: ink }}>7</Text>
        <View style={{ flex: 1 }} />
        {bar("100%", 1)}
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>{bar(14)}{bar(10)}</View>
      </View>
    );
  else if (k === "tableau")
    body = (
      <View style={{ flex: 1, padding: 7, gap: 5 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: ink }} />
            {bar(30)}
            <View style={{ flex: 1 }} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 9, color: ink }}>{[4, 9, 15][i]}</Text>
          </View>
        ))}
      </View>
    );
  else if (k === "londres")
    body = (
      <View style={{ flex: 1, padding: 7, gap: 5, backgroundColor: ink }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flexDirection: "row", gap: 3 }}>
            {bar(10, 3, { backgroundColor: "#FFB000" })}
            {bar(28, 3, { backgroundColor: "#FFB000" })}
            <View style={{ flex: 1 }} />
            {bar(10, 3, { backgroundColor: "#FFB000" })}
          </View>
        ))}
      </View>
    );
  else if (k === "gare")
    body = (
      <View style={{ flex: 1 }}>
        <View style={{ height: 11, backgroundColor: ink, paddingHorizontal: 5, justifyContent: "center" }}>{bar(22, 2, { backgroundColor: paper })}</View>
        <View style={{ padding: 5, gap: 4 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 3, alignItems: "center" }}>
              {bar(9)}
              {bar(26)}
              <View style={{ flex: 1 }} />
              <View style={{ width: 7, height: 6, borderWidth: 1, borderColor: ink, borderRadius: 1 }} />
            </View>
          ))}
        </View>
      </View>
    );
  else
    body = (
      <View style={{ flex: 1, padding: 6, gap: 4 }}>
        <View style={{ flex: 1, flexDirection: "row", gap: 4 }}>
          <View style={[s.tile, { flex: 2 }]} />
          <View style={[s.tile, { flex: 1 }]} />
        </View>
        <View style={{ flex: 1, flexDirection: "row", gap: 4 }}>
          <View style={[s.tile, { flex: 1 }]} />
          <View style={[s.tile, { flex: 2 }]} />
        </View>
      </View>
    );
  return <View style={[s.thumb, { backgroundColor: k === "londres" ? ink : paper, borderColor: on ? colors.brandPrimary : colors.border, borderWidth: on ? 2.5 : 1 }]}>{body}</View>;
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
      return iosAlert("Quitter la disposition sur mesure ?", "L’écran reprend ce style ; vos cases sur mesure sont remplacées.", [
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
    <SubPage title="Transport" testID="settings-transport">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.mode === "transport" ? m.v : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
        </AfterTransition>
      </View>

      <Text style={s.groupTitle}>{t("Style de l’écran")}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.styles}>
        {STYLES.map((x) => (
          <PressableScale key={x.key} testID={`style-${x.key}`} onPress={() => (x.key === style && x.key !== "custom" ? undefined : applyStyle(x.key))} scaleTo={0.95} style={s.styleCard}>
            <Thumb k={x.key} on={x.key === style} />
            <Text style={[s.styleLabel, x.key === style && { color: colors.brandPrimary }]} numberOfLines={1}>
              {t(x.label)}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>
      <Text style={s.styleSub}>{t(cur.sub)}</Text>

      <Group title={t(cur.label)}>
        {style !== "custom" && style !== "gare" ? (
          <View style={s.countRow}>
            <Text style={s.countLabel}>{t("Transports à l’écran")}</Text>
            <View style={{ width: maxCount * 52 }}>
              <Segmented testID="transport-count" value={String(Math.min(count, maxCount))} onChange={(v) => setCount(Number(v))} options={counts.map((c) => ({ value: c, label: c }))} />
            </View>
          </View>
        ) : null}
        {style !== "custom" && style !== "gare" && count > rows && rows > 0 ? (
          <Row icon="info" tint={TINT.gray} label={`Ajoutez ${count - rows} ligne${count - rows > 1 ? "s" : ""} pour en voir ${count}`} chevron={false} onPress={() => router.push("/departs")} />
        ) : null}
        {style === "epure" ? (
          <MenuRow testID="transport-beside" icon="columns-2" tint={TINT.pink} label="À droite des départs" value={beside ?? "rien"} options={BESIDE} onChange={setBeside} />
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
        <ToggleRow icon="footprints" tint={TINT.green} label="Temps de marche" sub="« Partir dans… » sous les minutes" value={!!t0?.walking} onChange={(x) => m.setToggle("walking", x)} testID="toggle-walking" />
        <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
        <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" sub="« Pluie vers 17h » à côté de la météo" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
      </Group>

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
  styles: { gap: 10, paddingHorizontal: 2, paddingBottom: 2 },
  styleCard: { width: 100, alignItems: "center", gap: 6 },
  thumb: { width: 100, height: 62, borderRadius: 12, overflow: "hidden", borderWidth: 2.5 },
  tile: { borderRadius: 3, backgroundColor: "#111111" },
  styleLabel: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
  styleSub: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  countRow: { minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  countLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  note: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  search: { height: 46, borderRadius: 12, paddingHorizontal: 14, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
}));
