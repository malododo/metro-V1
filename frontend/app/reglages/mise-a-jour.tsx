// Réglages › Mise à jour de l'appli (V10, point 8 bis), comme Réglages › Général › Mise à jour logicielle d'iPhone et la
// page de mise à jour d'HyperOS : la version qui attend (nom, poids, nouveautés), « Télécharger et installer », la barre
// de téléchargement, « Redémarrer maintenant / Plus tard », « L'appli est à jour · Rechercher », et un interrupteur
// « Mises à jour automatiques ». La logique est dans src/appUpdates.ts.
// Sur le web (banc de captures) les mises à jour n'existent pas : ?apercu=disponible|telechargement|prete|ajour montre
// un état d'exemple, pour les photos.
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Updates from "expo-updates";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { getIcon, iconImage, subscribeIcon } from "@/src/appIcons";
import { checkForUpdate, downloadUpdate, previewStatus, restartNow, setAutoUpdates, updatesAvailable, useAppUpdate } from "@/src/appUpdates";
import { Group, SubPage, ToggleRow, useGrouped } from "@/src/components/IosList";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, radii, useTheme } from "@/src/theme";

function when(at: number | undefined): string | null {
  if (!at) return null;
  const d = new Date(at);
  const hm = d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toDateString() === d.toDateString();
  return today ? t(`Vérifié aujourd’hui à ${hm}`) : t(`Vérifié le ${d.toLocaleDateString(locale(), { day: "numeric", month: "long" })} à ${hm}`);
}

// La barre du vrai téléchargement (expo-updates donne l'avancement) : seulement dans l'APK
function LiveBar() {
  const u = Updates.useUpdates() as { downloadProgress?: number };
  const p = typeof u.downloadProgress === "number" ? u.downloadProgress : null;
  return p == null ? <ActivityIndicator style={{ marginTop: 14, alignSelf: "flex-start" }} /> : <Bar pct={p} />;
}

function Bar({ pct }: { pct: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.bar, { backgroundColor: colors.surfaceTertiary }]} testID="update-progress">
      <View style={[s.barFill, { width: `${Math.round(Math.max(0.03, Math.min(1, pct)) * 100)}%`, backgroundColor: colors.brandPrimary }]} />
    </View>
  );
}

export default function AppUpdatePage() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ apercu?: string }>();
  const live = useAppUpdate();
  const st = previewStatus(params.apercu) ?? live;
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const version = Constants.expoConfig?.version ?? "1.0";
  // en ouvrant la page : on cherche tout de suite (sauf si une mise à jour est déjà prête ou en route)
  useEffect(() => {
    if (updatesAvailable() && !["ready", "downloading", "checking"].includes(live.state)) checkForUpdate().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const label = st.info?.label ?? version;
  const size = st.info?.size ? (st.info.size / 1_000_000).toLocaleString(locale(), { maximumFractionDigits: 1 }) : null; // en Mo

  const card = (sub: string, body?: ReactNode) => (
    <View style={[s.card, { backgroundColor: g.card }]} testID={`update-${st.state}`}>
      <View style={s.top}>
        <Image source={iconImage(icon)} style={s.icon} contentFit="contain" />
        <View style={{ flex: 1 }}>
          <Text style={s.name}>{`Quai d’heure ${label}`}</Text>
          <Text style={s.sub}>{sub}</Text>
        </View>
      </View>
      {body}
    </View>
  );

  let main: ReactNode;
  if (st.state === "available") {
    main = (
      <>
        {card(
          size ? t(`Mise à jour · ${size} Mo`) : t("Mise à jour"),
          <>
            {st.info?.notes?.length ? (
              <>
                <Text style={s.p}>Nouveautés :</Text>
                {st.info.notes.map((n, i) => (
                  <View key={i} style={s.li}>
                    <View style={[s.dot, { backgroundColor: colors.onSurface }]} />
                    <Text style={s.liText}>{n}</Text>
                  </View>
                ))}
              </>
            ) : null}
            <Pressable onPress={() => router.push("/reglages/nouveautes")} hitSlop={8} testID="update-more">
              <Text style={[s.link, { color: colors.brandPrimary }]}>En savoir plus</Text>
            </Pressable>
          </>,
        )}
        <Pressable testID="update-download" onPress={() => downloadUpdate()} style={({ pressed }: { pressed: boolean }) => [s.big, { backgroundColor: colors.brandPrimary, opacity: pressed ? 0.85 : 1 }]}>
          <Text style={[s.bigText, { color: colors.onBrandPrimary }]}>Télécharger et installer</Text>
        </Pressable>
      </>
    );
  } else if (st.state === "downloading") {
    main = card(
      size ? t(`Téléchargement… ${size} Mo`) : t("Téléchargement…"),
      <>
        {updatesAvailable() ? <LiveBar /> : <Bar pct={0.54} />}
        <Text style={s.note}>Vous pouvez quitter cette page : le téléchargement continue.</Text>
      </>,
    );
  } else if (st.state === "ready") {
    main = (
      <>
        {card(t("Prête à installer"), <Text style={s.p}>L’appli redémarre en 2 secondes. Vos lieux, vos réglages et votre écran ne changent pas.</Text>)}
        <Pressable testID="update-restart" onPress={restartNow} style={({ pressed }: { pressed: boolean }) => [s.big, { backgroundColor: colors.brandPrimary, opacity: pressed ? 0.85 : 1 }]}>
          <Text style={[s.bigText, { color: colors.onBrandPrimary }]}>Redémarrer maintenant</Text>
        </Pressable>
        <Pressable testID="update-later" onPress={() => router.back()} style={s.ghost}>
          <Text style={[s.ghostText, { color: colors.brandPrimary }]}>Plus tard</Text>
        </Pressable>
      </>
    );
  } else {
    // à jour, en cours de recherche, impossible de vérifier, ou appli sans mises à jour (web, développement)
    const line =
      st.state === "off"
        ? t("Les mises à jour arrivent ici, dans l’appli Android.")
        : st.state === "checking"
          ? t("Recherche d’une mise à jour…")
          : st.state === "error"
            ? t("Impossible de vérifier pour le moment.")
            : t("L’appli est à jour.");
    main = (
      <View style={s.ok} testID={`update-${st.state}`}>
        <Image source={iconImage(icon)} style={s.okIcon} contentFit="contain" />
        <Text style={s.okName}>{`Quai d’heure ${version}`}</Text>
        <Text style={s.okLine}>{line}</Text>
        {st.state !== "off" && st.state !== "checking" && when(st.checkedAt) ? <Text style={s.okWhen}>{when(st.checkedAt)}</Text> : null}
        {st.state === "checking" ? (
          <ActivityIndicator style={{ marginTop: 14 }} color={colors.muted} />
        ) : st.state !== "off" ? (
          <Pressable testID="update-check" onPress={() => checkForUpdate()} style={s.ghost} hitSlop={6}>
            <Lucide name="refresh-cw" size={17} color={colors.brandPrimary} />
            <Text style={[s.ghostText, { color: colors.brandPrimary }]}>Rechercher</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <SubPage title="Mise à jour de l’appli" back="Réglages" testID="settings-app-update">
      {main}
      <Group footer="Elles se téléchargent en arrière-plan et s’installent la prochaine fois que vous ouvrez l’appli.">
        <ToggleRow testID="update-auto" label="Mises à jour automatiques" value={st.auto} onChange={setAutoUpdates} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginTop: 16, borderRadius: radii.card, padding: 18 },
  top: { flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { width: 60, height: 60, borderRadius: 14 },
  name: { fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -0.3, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted, marginTop: 2 },
  p: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface, marginTop: 14 },
  li: { flexDirection: "row", gap: 10, alignItems: "flex-start", marginTop: 6, paddingLeft: 4 },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 8 },
  liText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface },
  link: { fontFamily: fonts.regular, fontSize: 15, marginTop: 12 },
  note: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.muted, marginTop: 10 },
  bar: { height: 6, borderRadius: 3, overflow: "hidden", marginTop: 14 },
  barFill: { height: 6, borderRadius: 3 },
  big: { marginTop: 16, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  bigText: { fontFamily: fonts.semibold, fontSize: 17 },
  ghost: { marginTop: 10, height: 46, borderRadius: 23, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  ghostText: { fontFamily: fonts.regular, fontSize: 17 },
  ok: { alignItems: "center", marginTop: 28, marginBottom: 6, paddingHorizontal: 16 },
  okIcon: { width: 84, height: 84, borderRadius: 20 },
  okName: { fontFamily: fonts.semibold, fontSize: 20, letterSpacing: -0.3, color: c.onSurface, marginTop: 14 },
  okLine: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, marginTop: 4, textAlign: "center" },
  okWhen: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 2 },
}));
