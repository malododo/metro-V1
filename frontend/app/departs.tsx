// Mes départs : tout ce qui concerne « d'où je pars et quelles lignes je prends », au même endroit.
// Les lieux (domicile, travail), les lignes affichées sur l'écran (dans l'ordre), et les lignes proches à ajouter d'un geste.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";

import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { NearbyLines } from "@/src/components/NearbyLines";
import { StopsCard } from "@/src/components/StopsCard";
import { PrimaryButton } from "@/src/components/ui";
import { startDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function Departures() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const p = m.profile;
  const editPlace = (k: "home" | "work") => {
    startDraft(k, m.device?.profiles?.[k]);
    router.push(`/setup/address?profile=${k}`);
  };
  return (
    <SubPage title="Mes départs" back="Accueil" testID="departures">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.heroIcon, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="map-pin" size={26} color={colors.onBrandPrimary} />
        </View>
        <Text style={s.heroText}>{t("D’où vous partez, et les lignes que l’écran affiche. Touchez un lieu pour le changer, une ligne pour la régler.")}</Text>
      </View>

      <Group title="Mes lieux" footer="L’écran passe tout seul du domicile au travail aux heures de trajet (Réglages de l’écran › Trajets).">
        {(["home", "work"] as const).map((k) => {
          const pr = m.device?.profiles?.[k];
          const set = !!pr?.station;
          const active = (m.device?.active_profile ?? "home") === k;
          return (
            <Row
              key={k}
              testID={`place-${k}`}
              icon={k === "home" ? "house" : "briefcase"}
              tint={k === "home" ? TINT.blue : TINT.orange}
              label={k === "home" ? "Domicile" : "Travail"}
              sub={set ? `${pr?.address?.label ?? pr?.station?.name}${pr?.line?.code ? ` · ${t("ligne")} ${pr.line.code} → ${pr?.direction ?? "les deux sens"}` : ""}` : "Pas encore renseigné"}
              value={!set ? "Ajouter" : active ? "À l’écran" : "Modifier"}
              onPress={() => editPlace(k)}
            />
          );
        })}
      </Group>

      {p ? (
        <View>
          <Text style={s.groupTitle}>{t("Lignes affichées")}</Text>
          <StopsCard profile={p} transit={m.v?.transit} count={m.custom ? 3 : m.count} onPatch={m.patchProfile} onAdd={m.addExtra} onEditMain={m.editJourney} />
          <Text style={s.footer}>{t("Les premières de la liste s’affichent sur l’écran. « Modifier l’ordre » pour en changer.")}</Text>
        </View>
      ) : (
        <View style={{ marginTop: 18 }}>
          <PrimaryButton testID="departures-first" label="Choisir mon domicile" onPress={() => editPlace("home")} />
        </View>
      )}

      {p ? <NearbyLines profile={p} onAdd={(x) => m.patchProfile({ extras: [...(p.extras ?? []), x] })} /> : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 16, borderRadius: 20, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 },
  heroIcon: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  heroText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface },
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
