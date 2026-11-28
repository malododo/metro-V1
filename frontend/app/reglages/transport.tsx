// Réglages de l'écran › Transport (V11, D13, maquette « transport-v11 ») : l'aperçu en direct en haut, puis une page
// courte : « Style » (la page des vrais rendus), les options du style avec la ligne « Séparation » (sa sous-page), et les
// informations sous les minutes. Le nombre de lignes et leur ordre se règlent dans Mes lieux (app/departs.tsx).
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { cardStyleLabel } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { GareSheet } from "@/src/components/GareSheet";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";
import { Beside, useTransportStyle } from "@/src/transportStyle";
import { useMetro } from "@/src/useMetro";

const BESIDE: MenuOption<Beside>[] = [
  { value: "rien", label: "Rien", sub: "Les départs prennent toute la largeur" },
  { value: "agenda", label: "L’agenda", sub: "Les rendez-vous du jour et des suivants" },
  { value: "anniv", label: "Les anniversaires", sub: "Le prochain en grand" },
  { value: "journee", label: "Agenda et anniversaires", sub: "L’un au-dessus de l’autre" },
];
const BESIDE_SHORT: Record<Beside, string> = { rien: "Rien", agenda: "Agenda", anniv: "Anniversaires", journee: "Les deux" };

export default function TransportSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const p = m.profile;
  const t0 = p?.toggles;
  const { style, info: cur, beside, setBeside } = useTransportStyle();
  const [gareSheet, setGareSheet] = useState(false);

  return (
    <SubPage title="Transport" testID="settings-transport">
      <View style={{ marginTop: 16, paddingBottom: 6 }}>
        <AfterTransition height={226}>
          <WalnutFrame testID="preview-frame">
            <EinkPreview view={m.v ? { ...m.v, display_mode: "transport" } : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
          </WalnutFrame>
        </AfterTransition>
      </View>

      {/* V11 (D13, maquette « transport-v11 ») : une page courte — le style, ses options (la séparation n'y est plus
          qu'une ligne, qui ouvre sa sous-page), les informations. Les lignes de l'écran se rangent dans Mes lieux. */}
      <Group>
        <Row testID="transport-style-row" icon="sparkles" tint={TINT.pink} label="Style" value={t(cur.label)} onPress={() => router.push("/reglages/style" as any)} />
      </Group>

      {/* V11 (D17) : l'onglet du tableau d'une grande gare, comme sur les quais : les départs ou les arrivées */}
      {style === "gare" && m.device?.gare ? (
        <>
          <Text style={s.head}>{t("Tableau")}</Text>
          <Segmented
            testID="transport-gare-board"
            value={m.device.gare.board ?? "departs"}
            onChange={(v) => {
              const gare = { ...m.device!.gare!, board: v };
              m.patchDevice({ gare }, { gare });
            }}
            options={[
              { value: "departs" as const, label: t("Départs") },
              { value: "arrivees" as const, label: t("Arrivées") },
            ]}
          />
        </>
      ) : null}

      <Group title={`${t("Options")} · ${t(cur.label)}`} footer={style !== "gare" ? "Séparation : les traits entre les cases de l’écran." : undefined}>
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
        {style !== "gare" ? (
          <Row testID="transport-separation" icon="layout-grid" tint={TINT.teal} label="Séparation" value={t(cardStyleLabel(m.device?.card_style ?? "discret"))} onPress={() => router.push("/reglages/separations" as any)} />
        ) : null}
      </Group>
      {style === "gare" ? <Text style={s.note}>{t("Horaires réels, et retards en direct quand la SNCF ou les CFF les publient.")}</Text> : null}

      {style !== "gare" ? (
        <Group title="Informations">
          <ToggleRow icon="footprints" tint={TINT.purple} label="Temps de marche" value={!!t0?.walking} onChange={(x) => m.setToggle("walking", x)} testID="toggle-walking" />
          <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
          <ToggleRow icon="radio" tint={TINT.green} label="Direct ou prévu" value={t0?.live !== false} onChange={(x) => m.setToggle("live", x)} testID="toggle-live" />
          <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
        </Group>
      ) : null}

      <GareSheet visible={gareSheet} onClose={() => setGareSheet(false)} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  note: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
