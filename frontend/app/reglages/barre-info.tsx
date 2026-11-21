// Réglages de l'écran › Écran › Barre d'info (10.0) : une seule barre au pied de l'écran de l'objet, avec des
// priorités — 1. une perturbation grave sur une de vos lignes (bandeau noir), 2. sinon le prochain rendez-vous dans
// l'heure avec l'heure de départ conseillée, 3. une perturbation légère devient un petit ⚠ dans la case de sa ligne.
// Deux infos qui comptent alternent toutes les 5 minutes (« • 1/2 »), jamais chaque minute (l'encre clignoterait).
// Le rendez-vous suit l'interrupteur « Prochain rendez-vous » de la page Agenda : un lien ici, pas une copie.
import { useRouter } from "expo-router";
import React from "react";
import { View } from "react-native";

import { InfoLead } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { reglerDans } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const LEADS: MenuOption<InfoLead>[] = [
  { value: 10, label: "10 min", sub: "C'est tout près" },
  { value: 15, label: "15 min" },
  { value: 20, label: "20 min", sub: "Le plus courant" },
  { value: 30, label: "30 min" },
  { value: 45, label: "45 min" },
  { value: 60, label: "1 h", sub: "Pour aller loin" },
  { value: 0, label: "Ne pas l'indiquer", sub: "L'heure et le titre seulement" },
];

// Les trois priorités, dans l'ordre, telles que l'objet les montre
function Priority({ n, title, sub, look }: { n: number; title: string; sub: string; look: "black" | "outline" | "warn" }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ink = colors.einkInk, paper = colors.einkBg;
  return (
    <View style={s.prio} testID={`info-priority-${n}`}>
      <Text style={[s.prioN, { color: colors.muted }]}>{n}</Text>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={s.prioTitle}>{t(title)}</Text>
        {/* le dessin de l'objet, en petit */}
        {look === "black" ? (
          <View style={[s.bar, { backgroundColor: ink }]}>
            <Text style={[s.barText, { color: paper }]} numberOfLines={1}>⚠  {t("T2 · Travaux 14–15 nov. inclus")}</Text>
          </View>
        ) : look === "outline" ? (
          <View style={[s.bar, { borderWidth: 1.5, borderColor: ink, backgroundColor: paper }]}>
            <Text style={[s.barText, { color: ink }]} numberOfLines={1}>{t("20:00 · Cours de chimie · partir à 19:40")}</Text>
          </View>
        ) : (
          <View style={[s.tile, { borderColor: colors.border, backgroundColor: paper }]}>
            <Text style={[s.barText, { color: ink }]} numberOfLines={1}>T2  {t("Porte de Versailles")}</Text>
            <View style={[s.tri, { borderBottomColor: ink }]} />
          </View>
        )}
        <Text style={s.prioSub}>{t(sub)}</Text>
      </View>
    </View>
  );
}

export default function InfoBarSettings() {
  const m = useMetro();
  const router = useRouter();
  const d = m.device;
  const agendaOn = d?.agenda_on_screen ?? true;
  return (
    <SubPage title="Barre d’info" back="Écran" testID="settings-info-bar" lead="La ligne en bas de l’écran : ce qu’elle montre, dans l’ordre de priorité.">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v ? { ...m.v, display_mode: "transport" } : undefined} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      <Group title="Dans la barre">
        <ToggleRow
          testID="info-alerts"
          icon="triangle-alert"
          tint={TINT.red}
          label="Perturbation grave"
          sub="Sur une de vos lignes : bandeau noir"
          value={d?.info_alerts ?? true}
          onChange={(v) => m.patchDevice({ info_alerts: v }, { info_alerts: v })}
        />
        <Row
          testID="info-agenda-link"
          icon="calendar-days"
          tint={TINT.pink}
          label="Prochain rendez-vous"
          sub={reglerDans(null, "Agenda")}
          value={agendaOn ? "Oui" : "Non"}
          onPress={() => router.push("/reglages/agenda?from=ecran" as any)}
        />
        <MenuRow
          testID="info-lead"
          icon="footprints"
          tint={TINT.purple}
          label="Temps pour y aller"
          value={(d?.info_lead ?? 20) as InfoLead}
          options={LEADS}
          onChange={(v) => m.patchDevice({ info_lead: v }, { info_lead: v })}
        />
      </Group>

      <Group title="L’ordre" footer="Si deux infos comptent en même temps, elles alternent toutes les 5 minutes, avec « • 1/2 ». Jamais chaque minute : l’encre clignoterait.">
        <Priority n={1} look="black" title="Une perturbation grave" sub="Trafic interrompu ou très perturbé sur une de vos lignes." />
        <Priority n={2} look="outline" title="Sinon, le prochain rendez-vous" sub="Dans l’heure, avec l’heure à laquelle partir." />
        <Priority n={3} look="warn" title="Une perturbation légère" sub="Elle ne prend pas la barre : un petit ⚠ dans la case de la ligne." />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  prio: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  prioN: { fontFamily: fonts.semibold, fontSize: 16, width: 14, paddingTop: 1 },
  prioTitle: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  prioSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  bar: { height: 26, borderRadius: 6, paddingHorizontal: 10, justifyContent: "center" },
  barText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  tile: { height: 30, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tri: { width: 0, height: 0, borderLeftWidth: 7, borderRightWidth: 7, borderBottomWidth: 13, borderLeftColor: "transparent", borderRightColor: "transparent" },
}));
