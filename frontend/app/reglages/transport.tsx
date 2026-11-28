// Réglages de l'écran › Transport (V10, point 12). L'aperçu en direct en haut ; « Style » ouvre la page des vrais rendus
// (Quai, Épuré, Tableau, Magazine, Londres, Gare) ; « Lignes sur l'écran : 1 à 4 » ; les lignes dans l'ordre de l'objet,
// qu'on range au doigt (celles au-delà du nombre choisi sont grisées) ; les options du style ; la séparation entre les
// cases de l'écran Transport (avant dans la page Séparations, qui disparaît) ; les informations sous les minutes.
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { Widget } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { GareSheet } from "@/src/components/GareSheet";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { ScreenLinesList } from "@/src/components/ScreenLinesList";
import { SeparationPicker } from "@/src/components/SeparationPicker";
import { stopRows } from "@/src/components/StopsCard";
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
  const rows = stopRows(p).length;
  const { style, info: cur, beside, setBeside, toTransport } = useTransportStyle();
  const transitW = (p?.widgets ?? []).find((w: Widget) => w.type === "transit");
  const count = beside && beside !== "rien" ? Number(transitW?.settings?.count ?? 2) : m.count;
  const maxCount = beside && beside !== "rien" ? 2 : 4;
  const setCount = (n: number) => {
    if (beside && beside !== "rien" && p?.widgets) {
      m.patchProfile({ widgets: p.widgets.map((w: Widget) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: n } } : w)) });
    } else m.patchProfile({ transport_count: n, widgets: null });
    toTransport();
  };
  const [gareSheet, setGareSheet] = useState(false);
  const counts = ["1", "2", "3", "4"].slice(0, maxCount);
  const countable = style !== "custom" && style !== "gare";

  return (
    <SubPage title="Transport" testID="settings-transport">
      <View style={{ marginTop: 16, paddingBottom: 6 }}>
        <AfterTransition height={226}>
          <WalnutFrame testID="preview-frame">
            <EinkPreview view={m.v ? { ...m.v, display_mode: "transport" } : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
          </WalnutFrame>
        </AfterTransition>
      </View>

      <Group footer={cur.sub}>
        <Row testID="transport-style-row" icon="palette" tint={TINT.purple} label="Style" value={t(cur.label)} onPress={() => router.push("/reglages/style" as any)} />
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

      {countable ? (
        <>
          <Text style={s.head}>{t("Lignes sur l’écran")}</Text>
          <Segmented testID="transport-count" value={String(Math.min(count, maxCount))} onChange={(v) => setCount(Number(v))} options={counts.map((c) => ({ value: c, label: c }))} />
        </>
      ) : null}

      {/* V11 : en style Gare, l'écran montre le tableau de la gare : pas de lignes, de séparations ni d'infos de ligne ici */}
      {style !== "gare" ? (
        <>
          <Text style={s.head}>{t("Mes lignes, dans l’ordre")}</Text>
          <ScreenLinesList draggable />
          <Group>
            <Row testID="transport-add-line" icon="plus" tint={TINT.blue} label="Ajouter une ligne" onPress={() => router.push("/carte?want=lines" as any)} />
            {countable && count > rows && rows > 0 ? <Row icon="info" tint={TINT.gray} label={`Ajoutez ${count - rows} ligne${count - rows > 1 ? "s" : ""} pour en voir ${count}`} chevron={false} onPress={() => router.push("/carte?want=lines" as any)} /> : null}
          </Group>
        </>
      ) : null}

      <Group title={`${t("Options")} · ${t(cur.label)}`}>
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
      {style === "gare" ? <Text style={s.note}>{t("Horaires réels, et retards en direct quand la SNCF ou les CFF les publient.")}</Text> : null}

      {/* V10, point 12 : la séparation de l'écran Transport vit ici (celle de Maison, dans la page Maison) */}
      {style !== "gare" ? (
        <>
          <Group title="Séparation" footer="Les traits entre les cases de l’écran Transport.">
            <SeparationPicker testID="separations" value={m.device?.card_style ?? "discret"} onChange={(v) => m.patchDevice({ card_style: v }, { card_style: v })} />
          </Group>

          <Group title="Informations">
            <ToggleRow icon="footprints" tint={TINT.purple} label="Temps de marche" sub="« Partir dans… » sous les minutes" value={!!t0?.walking} onChange={(x) => m.setToggle("walking", x)} testID="toggle-walking" />
            <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
            <ToggleRow icon="radio" tint={TINT.green} label="Direct ou prévu" sub="Après « min » : un signal si la minute est en direct, « prévu » sinon" value={t0?.live !== false} onChange={(x) => m.setToggle("live", x)} testID="toggle-live" />
            <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" sub="« Pluie vers 17h » à côté de la météo" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
          </Group>
        </>
      ) : null}

      <GareSheet visible={gareSheet} onClose={() => setGareSheet(false)} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  note: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
