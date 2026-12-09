// Réglages de l'écran › Transport (V11 suite, point 1, maquette « Transport (Épuré) ») : l'aperçu en direct en haut,
// « Style », puis — sauf en style Gare, qui montre une gare et pas des lignes — « Lignes sur l'écran » (1 à 4) et
// « Mes lignes, dans l'ordre » (rangées à la poignée, celles en trop en réserve) avec « Ajouter une ligne » ; les options
// du style ; et « Informations › 4 sur 4 », la sous-page des informations sous les minutes. Mes lieux ne règle plus le
// nombre de lignes (un seul endroit).
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "@/src/components/TText";

import { cardStyleLabel } from "@/src/api";
import { LitPreview, useLit } from "@/src/components/LitPreview";
import { GareSheet } from "@/src/components/GareSheet";
import { TransportLines } from "@/src/components/TransportLines";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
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

/** Combien des quatre informations sont allumées (« Informations › 3 sur 4 »). */
function infosOn(m: ReturnType<typeof useMetro>) {
  const t0 = m.profile?.toggles;
  return [!!t0?.walking, !!t0?.departures, t0?.live !== false, m.profile?.rain_alert ?? true].filter(Boolean).length;
}

export default function TransportSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const p = m.profile;
  const t0 = p?.toggles;
  const { style, info: cur, beside, setBeside } = useTransportStyle();
  const [gareSheet, setGareSheet] = useState(false);
  const { lit, light } = useLit();

  return (
    <SubPage title="Transport" testID="settings-transport">
      {/* V12.1 (point 5) : « Fond noir » et « Heure et météo en bas » s'allument en orange sur l'aperçu */}
      <LitPreview lit={lit} transport caption={false} />

      <Group>
        <Row testID="transport-style-row" icon="sparkles" tint={TINT.pink} label="Style" value={t(cur.label)} onPress={() => router.push("/reglages/style" as any)} />
      </Group>

      {/* V11 suite, point 1 : le nombre de lignes et leur ordre reviennent ici, sauf en style Gare (et Sur mesure, où
          chaque case choisit sa ligne) */}
      {style !== "gare" && style !== "custom" ? (
        <>
          {/* V11 (PDF suite n°2, point 8) : « Sur l'écran » et « En réserve », comme les réglages d'iOS */}
          <TransportLines />
        </>
      ) : null}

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
          {/* V13 (09/12, Malo) : les grandes lignes ou les RER et Transilien — sinon, dans une grande gare de Paris, les
              RER remplissent tout le tableau */}
          <Text style={s.head}>{t("Trains")}</Text>
          <Segmented
            testID="transport-gare-trains"
            value={m.device.gare.trains ?? "tous"}
            onChange={(v) => {
              const gare = { ...m.device!.gare!, trains: v };
              m.patchDevice({ gare }, { gare });
            }}
            options={[
              { value: "tous" as const, label: t("Tous") },
              { value: "grandes" as const, label: t("Grandes lignes") },
              { value: "rer" as const, label: t("RER") }, // avec les Transilien (dit dans la note du bas)
            ]}
          />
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
          <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={!!m.device?.transport_dark} onChange={(x) => (m.patchDevice({ transport_dark: x }, { transport_dark: x }), light(x ? t("Fond noir, texte blanc") : t("Fond blanc, texte noir"), 0.5))} testID="toggle-transport-dark" />
        ) : null}
        {style === "epure" && beside === "rien" ? (
          <ToggleRow
            icon="panel-bottom"
            tint={TINT.gray}
            label="Heure et météo en bas"
            value={!!t0?.time && !!t0?.weather}
            onChange={(x) => {
              if (!p) return;
              m.patchProfile({ toggles: { ...p.toggles, time: x, weather: x } });
              light(x ? t("L’heure et la météo, en bas") : t("L’heure et la météo disparaissent"), 0.86);
            }}
            testID="toggle-footer"
          />
        ) : null}
        {style !== "gare" ? (
          <Row testID="transport-separation" icon="layout-grid" tint={TINT.teal} label="Séparation" value={t(cardStyleLabel(m.device?.card_style ?? "discret"))} onPress={() => router.push("/reglages/separations" as any)} />
        ) : null}
      </Group>
      {style === "gare" ? (
        <Text style={s.note}>
          {t("Horaires réels, et retards en direct quand la SNCF ou les CFF les publient.")}{" "}
          {t("Grandes lignes : TGV, OUIGO, Intercités, TER. RER : avec les Transilien. La voie s’affiche une vingtaine de minutes avant le départ (avant, le hall) ; les RER n’en ont pas.")}
        </Text>
      ) : null}

      {style !== "gare" ? (
        <Group>
          <Row testID="transport-informations" icon="info" tint={TINT.blue} label="Informations" value={`${infosOn(m)} ${t("sur")} 4`} onPress={() => router.push("/reglages/informations" as any)} />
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
