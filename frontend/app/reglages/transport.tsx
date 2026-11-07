// Réglages › Transport : combien de transports sur l'écran (ou sa disposition sur mesure), lesquels, et les infos affichées.
import { useRouter } from "expo-router";
import { Text, View } from "react-native";

import { iosAlert } from "@/src/components/Dialog";
import { BoardStyle, PACE_LABEL, SCREEN_PRESETS, Widget } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { NearbyLines } from "@/src/components/NearbyLines";
import { StopsCard } from "@/src/components/StopsCard";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const COUNTS = [
  { n: 1, label: "Un transport", sub: "Très grandes minutes, « Partez dans… »" },
  { n: 2, label: "Deux transports", sub: "Côte à côte" },
  { n: 3, label: "Trois transports", sub: "L’un sous l’autre" },
];
// Styles inspirés des afficheurs d'autres réseaux (écran Transport par défaut)
const STYLES: MenuOption<BoardStyle>[] = [
  { value: "epure", label: "Paris épuré", sub: "Grandes minutes, le style de base" },
  { value: "tableau", label: "Tableau des départs", sub: "Lignes, destinations, minutes en colonne" },
  { value: "londres", label: "Londres", sub: "Matrice lumineuse sur fond noir" },
];

export default function TransportSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const p = m.profile;
  const t = p?.toggles;
  const walkMin = p ? Math.max(1, p.walk_auto + p.walk_adjust) : 0;

  const apply = (n: number) => {
    m.patchProfile({ transport_count: n, widgets: null });
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };
  const pick = (n: number | "custom") => {
    if (n === "custom") return router.push("/screen-editor");
    // ne pas perdre une disposition sur mesure par erreur
    if (m.custom)
      return iosAlert("Remplacer la disposition sur mesure ?", `L’écran affichera ${COUNTS[n - 1].label.toLowerCase()}, sans vos widgets.`, [
        { text: "Annuler", style: "cancel" },
        { text: "Remplacer", style: "destructive", onPress: () => apply(n) },
      ]);
    apply(n);
  };
  // Sous les départs : l'heure et la météo, ou l'agenda, ou les anniversaires (une disposition prête, modifiable ensuite)
  type Under = "heure" | "agenda" | "anniv" | "journee" | "autre";
  const types = (m.profile?.widgets ?? []).map((w: Widget) => w.type).sort().join(",");
  const under: Under = !m.custom
    ? "heure"
    : types === "agenda,clock,transit,weather"
      ? "agenda"
      : types === "birthday,clock,transit,weather"
        ? "anniv"
        : types === "agenda,birthday,clock,transit,weather"
          ? "journee"
          : "autre";
  const UNDER: MenuOption<Under>[] = [
    { value: "heure", label: "L’heure et la météo", sub: "L’écran de base" },
    { value: "agenda", label: "L’agenda", sub: "À droite des départs, la liste du jour et des suivants" },
    { value: "anniv", label: "Les anniversaires", sub: "À droite des départs, le prochain en grand" },
    { value: "journee", label: "Agenda et anniversaires", sub: "L’agenda au-dessus, l’anniversaire du jour dessous" },
  ];
  const setUnder = (u: Under) => {
    if (u === "autre") return;
    if (u === "heure") return apply(Math.min(m.count, 3) || 1);
    const id = u === "agenda" ? "departs_agenda" : u === "anniv" ? "departs_anniv" : "journee";
    const ws = SCREEN_PRESETS.find((x) => x.id === id)!.widgets().map((w) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: Math.max(1, Math.min(2, m.rowsCount)) } } : w));
    m.patchProfile({ widgets: ws });
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };
  const countOptions: MenuOption<number | "custom">[] = [
    ...COUNTS.map((c) => ({ value: c.n, label: c.label, sub: c.n > m.rowsCount ? `Ajoutez-en ${c.n - m.rowsCount} plus bas` : c.sub })),
    { value: "custom", label: "Sur mesure", sub: "Vos widgets, où vous voulez" },
  ];

  return (
    <SubPage title="Transport" testID="settings-transport">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.mode === "transport" ? m.v : undefined} fallback={{ station: p?.station?.name, line: p?.line, direction: p?.both_directions ? null : p?.direction }} />
        </AfterTransition>
      </View>

      <Group title="Sur l’écran" footer={m.custom ? "Disposition sur mesure : chaque case se règle dans l’éditeur (Affichage › Sur mesure), avec ses tailles et son contenu." : "Les styles « Tableau » et « Londres » s’inspirent des afficheurs d’autres réseaux."}>
        <MenuRow
          testID="transport-count"
          icon="layout-grid"
          tint={TINT.blue}
          label="Affichage"
          value={m.custom ? "custom" : m.count}
          options={countOptions}
          onChange={pick}
        />
        <MenuRow
          testID="transport-under"
          icon="rows-3"
          tint={TINT.pink}
          label="À côté"
          value={under}
          valueLabel={{ heure: "Heure, météo", agenda: "Agenda", anniv: "Anniversaires", journee: "Les deux", autre: "Sur mesure" }[under]}
          options={UNDER}
          onChange={setUnder}
        />
        {!m.custom ? (
          <MenuRow
            testID="transport-style"
            icon="tv-minimal"
            tint={TINT.orange}
            label="Style"
            value={m.device?.transport_style ?? "epure"}
            options={STYLES}
            onChange={(st) => m.patchDevice({ transport_style: st }, { transport_style: st })}
          />
        ) : null}
        <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={!!m.device?.transport_dark} onChange={(x) => m.patchDevice({ transport_dark: x }, { transport_dark: x })} testID="toggle-transport-dark" />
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
        <ToggleRow icon="footprints" tint={TINT.green}
          label="Temps de marche"
          sub={p ? `${walkMin} min + ${p.margin} min de marge · ${PACE_LABEL[p.pace]}` : undefined}
          value={!!t?.walking}
          onChange={(x) => m.setToggle("walking", x)}
          testID="toggle-walking"
        />
        <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
        <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" sub="« Pluie vers 17h » à côté de la météo" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
        <ToggleRow icon="panel-bottom" tint={TINT.gray}
          label="Heure et météo en bas"
          value={!!t?.time && !!t?.weather}
          onChange={(x) => p && m.patchProfile({ toggles: { ...p.toggles, time: x, weather: x } })}
          testID="toggle-footer"
        />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
