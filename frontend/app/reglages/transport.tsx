// Réglages › Transport : combien de transports sur l'écran (ou sa disposition sur mesure), lesquels, et les infos affichées.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { PACE_LABEL } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { CheckRow, Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { NearbyLines } from "@/src/components/NearbyLines";
import { StopsCard } from "@/src/components/StopsCard";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const COUNTS = [
  { n: 1, label: "Un transport", sub: "Très grandes minutes, « Partez dans… »" },
  { n: 2, label: "Deux transports", sub: "Côte à côte" },
  { n: 3, label: "Trois transports", sub: "L’un sous l’autre" },
];

export default function TransportSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const [confirm, setConfirm] = useState<number | null>(null);
  const p = m.profile;
  const t = p?.toggles;
  const walkMin = p ? Math.max(1, p.walk_auto + p.walk_adjust) : 0;

  const pick = (n: number) => {
    if (m.custom && confirm !== n) return setConfirm(n); // ne pas perdre une disposition sur mesure par erreur
    setConfirm(null);
    m.patchProfile({ transport_count: n, widgets: null });
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };

  return (
    <SubPage title="Transport" testID="settings-transport">
      <View style={{ marginTop: 16 }}>
        <EinkPreview view={m.mode === "transport" ? m.v : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
      </View>

      <Group title="Sur l’écran" footer={confirm ? `Touchez encore « ${COUNTS[confirm - 1].label} » pour remplacer votre disposition sur mesure.` : undefined}>
        {COUNTS.map((c) => (
          <CheckRow
            key={c.n}
            testID={`transport-count-${c.n}`}
            label={c.label}
            sub={c.n > m.rowsCount ? `${c.sub} · ajoutez-en ${c.n - m.rowsCount} ci-dessous` : c.sub}
            selected={!m.custom && m.count === c.n}
            onPress={() => pick(c.n)}
          />
        ))}
        <Row testID="transport-count-custom" label="Sur mesure" sub="Vos widgets, placés où vous voulez" value={m.custom ? "Activé" : undefined} onPress={() => router.push("/screen-editor")} />
      </Group>

      {p ? (
        <View>
          <Text style={s.groupTitle}>Mes transports</Text>
          <StopsCard profile={p} transit={m.v?.transit} count={m.custom ? 3 : m.count} onPatch={m.patchProfile} onAdd={m.addExtra} onEditMain={m.editJourney} />
          <Text style={s.footer}>Les premiers de la liste s’affichent. « Modifier l’ordre » pour en changer.</Text>
        </View>
      ) : null}

      {p ? <NearbyLines profile={p} onAdd={(x) => m.patchProfile({ extras: [...(p.extras ?? []), x] })} /> : null}

      <Group title="Informations">
        <ToggleRow
          label="Temps de marche"
          sub={p ? `${walkMin} min + ${p.margin} min de marge · ${PACE_LABEL[p.pace]}` : undefined}
          value={!!t?.walking}
          onChange={(x) => m.setToggle("walking", x)}
          testID="toggle-walking"
        />
        <ToggleRow label="Passages suivants" value={!!t?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
        <ToggleRow label="Pluie annoncée" sub="« Pluie vers 17h » à côté de la météo" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
        <ToggleRow
          label="Heure et météo en bas"
          value={!!t?.time && !!t?.weather}
          onChange={(x) => p && m.patchProfile({ toggles: { ...p.toggles, time: x, weather: x } })}
          testID="toggle-footer"
        />
      </Group>

      <Group>
        <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={!!m.device?.transport_dark} onChange={(x) => m.patchDevice({ transport_dark: x }, { transport_dark: x })} testID="toggle-transport-dark" />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
