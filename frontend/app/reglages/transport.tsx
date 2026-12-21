// Réglages de l'écran › Transport (V11 suite, point 1, maquette « Transport (Épuré) ») : l'aperçu en direct en haut,
// « Style », puis — sauf en style Gare, qui montre une gare et pas des lignes — « Lignes sur l'écran » (1 à 4) et
// « Mes lignes, dans l'ordre » (rangées à la poignée, celles en trop en réserve) avec « Ajouter une ligne » ; les options
// du style ; et « Informations › 4 sur 4 », la sous-page des informations sous les minutes. Mes lieux ne règle plus le
// nombre de lignes (un seul endroit).
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { api, cardStyleLabel } from "@/src/api";
import { LitPreview, useLit } from "@/src/components/LitPreview";
import { GareSheet } from "@/src/components/GareSheet";
import { TransportLines } from "@/src/components/TransportLines";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, fs, radii, ink } from "@/src/theme";
import { Beside, useTransportStyle } from "@/src/transportStyle";
import { useMetro } from "@/src/useMetro";

const BESIDE: MenuOption<Beside>[] = [
  { value: "rien", label: "Rien", sub: "Les départs prennent toute la largeur" },
  { value: "agenda", label: "L’agenda", sub: "Les rendez-vous du jour et des suivants" },
  { value: "anniv", label: "Les anniversaires", sub: "Le prochain en grand" },
  { value: "journee", label: "Agenda et anniversaires", sub: "L’un au-dessus de l’autre" },
];
const BESIDE_SHORT: Record<Beside, string> = { rien: "Rien", agenda: "Agenda", anniv: "Anniversaires", journee: "Les deux" };
// V13 (09/12, Malo : idée A, avec la gare en vedette de l'idée C) : le tableau et les trains en petits menus
type Board = "departs" | "arrivees";
type Trains = "tous" | "grandes" | "rer";
const BOARDS: MenuOption<Board>[] = [
  { value: "departs", label: "Départs", sub: "Les trains qui partent, et leur destination" },
  { value: "arrivees", label: "Arrivées", sub: "Les trains qui arrivent, et d’où ils viennent" },
];
const TRAINS: MenuOption<Trains>[] = [
  { value: "tous", label: "Tous les trains" },
  { value: "grandes", label: "Grandes lignes", sub: "TGV, OUIGO, Intercités, TER" },
  { value: "rer", label: "RER et Transilien" },
];
const TRAINS_SHORT: Record<Trains, string> = { tous: "Tous", grandes: "Grandes lignes", rer: "RER" };

function useGareRows(id: string | undefined, trains: Trains) {
  return useQuery({
    queryKey: ["gare-board", id ?? "", "departs", trains],
    enabled: !!id && id.startsWith("sncf:"),
    queryFn: () => api<{ rows: { type: string }[] }>(`/gares/board?id=${encodeURIComponent(id!)}&board=departs&trains=${trains}`, { timeout: 30000 }),
    staleTime: 600000,
  }).data?.rows;
}
/** La gare en vedette : son nom, ses trains, « Changer » (maquette V13, idée C). */
function GareCard({ onChange }: { onChange: () => void }) {
  const m = useMetro();
  const g = useGrouped();
  const s = useStyles();
  const gare = m.device?.gare;
  // les trains de la gare, d'après son tableau : les grandes lignes, puis « RER » s'il en passe (« TGV INOUI · OUIGO · RER »)
  const gl = useGareRows(gare?.id, "grandes");
  const rer = useGareRows(gare?.id, "rer");
  const kinds = gl || rer ? [...new Set((gl ?? []).map((r) => (/^TGV/i.test(r.type.trim()) ? "TGV" : r.type.trim())).filter(Boolean))].slice(0, 2).concat(rer?.length ? ["RER"] : []).join(" · ") : undefined;
  return (
    <PressableScale testID="transport-gare" onPress={onChange} scaleTo={0.98} style={[s.gareCard, { backgroundColor: g.card }]}>
      <View style={[s.gareIcon, { backgroundColor: TINT.indigo }]}>
        <Lucide name="train-front" size={20} color={ink.white} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.gareName} numberOfLines={1}>
          {gare?.name ?? t("Choisir une gare")}
        </Text>
        {gare && kinds ? (
          <Text style={s.gareKinds} numberOfLines={1}>
            {kinds}
          </Text>
        ) : null}
      </View>
      <Text style={s.gareChange}>{t(gare ? "Changer" : "Choisir")}</Text>
    </PressableScale>
  );
}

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

      {/* V13 (09/12, Malo : idée A + la gare en vedette) : la gare en carte, puis une seule liste — Tableau et Trains en
          petits menus, Fond noir */}
      {style === "gare" ? (
        <>
          <GareCard onChange={() => setGareSheet(true)} />
          {m.device?.gare ? (
            <Group>
              <MenuRow<Board>
                testID="transport-gare-board"
                icon="list"
                tint={TINT.blue}
                label="Tableau"
                value={m.device.gare.board ?? "departs"}
                options={BOARDS}
                onChange={(v) => {
                  const gare = { ...m.device!.gare!, board: v };
                  m.patchDevice({ gare }, { gare });
                }}
              />
              <MenuRow<Trains>
                testID="transport-gare-trains"
                icon="train-front-tunnel"
                tint={TINT.green}
                label="Trains"
                value={m.device.gare.trains ?? "tous"}
                valueLabel={TRAINS_SHORT[m.device.gare.trains ?? "tous"]}
                options={TRAINS}
                onChange={(v) => {
                  const gare = { ...m.device!.gare!, trains: v };
                  m.patchDevice({ gare }, { gare });
                }}
              />
              <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={!!m.device?.transport_dark} onChange={(x) => (m.patchDevice({ transport_dark: x }, { transport_dark: x }), light(x ? t("Fond noir, texte blanc") : t("Fond blanc, texte noir"), 0.5))} testID="toggle-transport-dark" />
            </Group>
          ) : null}
          <Text style={s.note}>{t("La voie s’affiche une vingtaine de minutes avant le départ ; avant, le hall. Les RER n’en ont pas.")}</Text>
        </>
      ) : null}

      {style !== "gare" ? (
      <Group title={`${t("Options")} · ${t(cur.label)}`}>
        {style === "epure" ? (
          <MenuRow testID="transport-beside" icon="columns-2" tint={TINT.pink} label="À droite" value={beside ?? "rien"} valueLabel={BESIDE_SHORT[beside ?? "rien"]} options={BESIDE} onChange={setBeside} />
        ) : null}
        {style === "londres" ? (
          <ToggleRow icon="sun" tint={TINT.yellow} label="Fond blanc" value={!!m.device?.london_light} onChange={(x) => m.patchDevice({ london_light: x }, { london_light: x })} testID="toggle-london-light" />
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
        <Row testID="transport-separation" icon="layout-grid" tint={TINT.teal} label="Séparation" value={t(cardStyleLabel(m.device?.card_style ?? "discret"))} onPress={() => router.push("/reglages/separations" as any)} />
      </Group>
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
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  note: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  gareCard: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 22, marginBottom: 0, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radii.card },
  gareIcon: { width: 36, height: 36, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  gareName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  gareKinds: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  gareChange: { fontFamily: fonts.regular, fontSize: fs.body, color: c.brandPrimary },
}));
