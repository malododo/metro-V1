// Réglages › À propos : la version (et sa date), le temps réel des grandes villes (10.0), les nouveautés de chaque mise à
// jour, le support, et « Réinitialiser l'appli ». Le petit secret de la version est toujours là (7 touchers).
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { Animated, Easing, Linking, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { forgetEverything, useDevice } from "@/src/api";
import { getIcon, iconImage, subscribeIcon } from "@/src/appIcons";
import { VersionRow } from "@/src/components/AppRows";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { CHANGELOG } from "@/src/changelog";
import { announce } from "@/src/easter";
import { locale, t } from "@/src/i18n";
import { COVERAGE_KEY, fetchCoverage } from "@/src/realtime";
import { COVER_KEY, fetchCover } from "@/src/coverage";
import { useGold } from "@/src/secrets";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { move } from "@/src/motion";

const SUPPORT_PHONE = "0634081684";
const SUPPORT_MAIL = "matthewbressishum@gmail.com";

const SHOWN = 3;

export default function About() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const gold = useGold();
  // 10.0 : combien des 30 plus grandes villes ont les minutes en direct (même cache que la page Temps réel)
  const { data: coverage } = useQuery({ queryKey: COVERAGE_KEY, queryFn: fetchCoverage, staleTime: 10 * 60_000 });
  // 10.0 : toute la France (même cache que la page Couverture)
  const { data: cover } = useQuery({ queryKey: COVER_KEY, queryFn: fetchCover, staleTime: 60 * 60_000, retry: false });
  const [open, setOpen] = useState<string | null>(CHANGELOG[0]?.version ?? null);
  const [allReleases, setAllReleases] = useState(false); // les 3 dernières versions, « … » pour les autres
  const spin = useRef(new Animated.Value(0)).current;
  const [said, setSaid] = useState<string | null>(null);
  const roll = () => {
    haptic("heavy");
    spin.setValue(0);
    move(spin, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    setSaid(announce());
    setTimeout(() => setSaid(null), 3500);
  };
  const version = Constants.expoConfig?.version ?? "1.0";
  const built = (Constants.expoConfig?.extra as { buildDate?: string } | undefined)?.buildDate;
  const builtLabel = built ? new Date(built).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" }) : CHANGELOG[0]?.date;

  const mail = () =>
    Linking.openURL(
      `mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(`Quai d’heure ${version}`)}&body=${encodeURIComponent(`\n\n—\nVersion ${version} · objet ${device?.device_id ?? "?"} · programme n° ${device?.firmware_version ?? "?"}`)}`,
    ).catch(() => undefined);
  const reset = () =>
    iosAlert(
      "Réinitialiser l’appli ?",
      "Ce téléphone oublie vos écrans, l’apparence et les rappels. Les objets gardent leurs réglages : pour en retrouver un, saisissez son code ou scannez son QR code.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Réinitialiser",
          style: "destructive",
          onPress: async () => {
            await forgetEverything();
            router.replace("/");
          },
        },
      ],
    );

  return (
    <SubPage title="À propos" back="Réglages" testID="settings-about">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        {/* clin d'œil : une longue pression fait faire un tour à l'icône, avec une annonce de quai */}
        <Pressable testID="about-icon" onLongPress={roll} delayLongPress={450}>
          <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}>
            <Image source={iconImage(icon)} style={s.heroIcon} contentFit="contain" />
          </Animated.View>
        </Pressable>
        {said ? <Text style={[s.said, { color: colors.brandPrimary }]}>« {t(said)} »</Text> : null}
        <Text style={s.heroName}>Quai d’heure</Text>
        <Text style={s.heroSub}>
          Version {version}
          {builtLabel ? ` · ${builtLabel}` : ""}
        </Text>
      </View>

      <Group footer={gold ? "Vous avez trouvé la ligne d’or. ✦" : "Fait avec soin, d’un quai à l’autre."}>
        <VersionRow />
        <Row icon="cpu" tint={TINT.gray} label="Programme de l’objet" value={device?.firmware_version != null ? `n° ${device.firmware_version}` : "—"} onPress={() => router.push("/reglages/objet")} />
        <Row testID="about-realtime" icon="radio" tint={TINT.green} label="Temps réel" value={coverage ? `${coverage.live} villes sur ${coverage.total}` : undefined} onPress={() => router.push("/reglages/temps-reel")} />
        <Row testID="about-coverage" icon="map" tint={TINT.blue} label="Couverture" value={cover ? t(`${cover.france.schedules} % des habitants`) : t("Toute la France")} onPress={() => router.push("/reglages/couverture" as any)} />
      </Group>

      <Group title="Crédits" footer="Application réalisée avec l’aide de l’IA.">
        <Row testID="credit-matthew" icon="lightbulb" tint={TINT.orange} label="Matthew" sub="Conception · a eu l’idée du projet" chevron={false} />
        <Row testID="credit-raphael" icon="pencil-ruler" tint={TINT.indigo} label="Raphaël" sub="Conception · a eu l’idée du projet" chevron={false} />
        <Row testID="credit-ia" icon="sparkles" tint={TINT.purple} label="Avec l’aide de l’IA" sub="Code de l’appli, du serveur et de l’objet" chevron={false} />
      </Group>

      <Group title="Nouveautés">
        {(allReleases ? CHANGELOG : CHANGELOG.slice(0, SHOWN)).map((r) => {
          const on = open === r.version;
          return (
            <View key={r.version}>
              <Pressable testID={`release-${r.version}`} onPress={() => setOpen(on ? null : r.version)} style={({ pressed }: { pressed: boolean }) => [s.release, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                <View style={[s.vTag, { backgroundColor: r.version === version ? colors.brandPrimary : colors.surfaceTertiary }]}>
                  <Text style={[s.vText, { color: r.version === version ? colors.onBrandPrimary : colors.onSurface }]}>{r.version}</Text>
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={s.relTitle} numberOfLines={2}>
                    {r.title}
                  </Text>
                  <Text style={s.relDate}>{r.date}</Text>
                </View>
                <Lucide name={on ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
              </Pressable>
              {on ? (
                <View style={s.items}>
                  {r.items.map((it, i) => (
                    <View key={i} style={s.item}>
                      <View style={[s.bullet, { backgroundColor: colors.brandPrimary }]} />
                      <Text style={s.itemText}>{it}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
        {CHANGELOG.length > SHOWN ? (
          <Pressable testID="releases-more" onPress={() => setAllReleases(!allReleases)} style={({ pressed }: { pressed: boolean }) => [s.more, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <View style={[s.moreDots, { backgroundColor: colors.surfaceTertiary }]}>
              <Lucide name={allReleases ? "chevron-up" : "ellipsis"} size={18} color={colors.muted} />
            </View>
            <Text style={[s.moreText, { color: colors.brandPrimary }]}>
              {allReleases ? t("Moins de versions") : `${t("Versions précédentes")} (${CHANGELOG.length - SHOWN})`}
            </Text>
          </Pressable>
        ) : null}
      </Group>

      <Group title="Support" footer="Un souci, une idée ? Écrivez-nous : la version et le code de l’objet sont ajoutés au message.">
        <Row testID="support-call" icon="phone" tint={TINT.green} label="Appeler" value="06 34 08 16 84" onPress={() => Linking.openURL(`tel:${SUPPORT_PHONE}`).catch(() => undefined)} />
        <Row testID="support-mail" icon="mail" tint={TINT.blue} label="Écrire un e-mail" onPress={mail} />
      </Group>

      <Group footer="Les réglages des objets restent enregistrés : seule l’appli de ce téléphone repart de zéro.">
        <Row testID="reset-app" label="Réinitialiser l’appli" danger chevron={false} onPress={reset} />
      </Group>
      {/* appli de développement seulement : tous les composants, en clair et en sombre */}
      {__DEV__ ? (
        <Group>
          <Row testID="about-reference" icon="palette" tint={TINT.gray} label="Composants" value="dév." onPress={() => router.push("/reference" as any)} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  said: { fontFamily: fonts.medium, fontSize: 14, marginTop: -4, marginBottom: 4 },
  more: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 52 },
  moreDots: { width: 44, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  moreText: { fontFamily: fonts.medium, fontSize: 16 },
  hero: { marginTop: 20, borderRadius: radii.card, paddingVertical: 22, alignItems: "center", gap: 4 },
  heroIcon: { width: 76, height: 76, marginBottom: 8 },
  heroName: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  heroSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  release: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  vTag: { minWidth: 44, height: 28, borderRadius: 14, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  vText: { fontFamily: fonts.semibold, fontSize: 14 },
  relTitle: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  relDate: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  items: { paddingLeft: 72, paddingRight: 16, paddingBottom: 12, gap: 8 },
  item: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  itemText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.onSurface },
}));
