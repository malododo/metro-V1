// Réglages du téléphone (roue crantée de l'accueil) : l'appli et ce téléphone, jamais ce que fait l'objet.
// V10 (version B, comme Réglages de l'écran) : le Compte en tête (compte, écrans, partage), puis six lignes, chacune
// une page réunie — Alertes (notifications + réveil du téléphone), Widgets et tableau, Apparence (thème, police,
// couleur, icône), Langue, Accessibilité, Horaires et carte (V11 ; la confidentialité est dans Aide et infos), Labo, Aide
// et infos (mise à jour, nouveautés, aide, présentation, à propos). La recherche trouve un réglage des deux côtés.
// Le test frontend/scripts/check-settings.js échoue si une même page est listée ici et dans Réglages de l'écran.
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import { useAppUpdate } from "@/src/appUpdates";
import { fetchBeta, useBetaToken } from "@/src/beta";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { useServerStatus, useMyDevices } from "@/src/api";
import { INTERFACE_NAME } from "@/src/components/LinesHero";
import { CHANGELOG } from "@/src/changelog";
import { useMetro } from "@/src/useMetro";
import { useAccount } from "@/src/account";
import { Avatar } from "@/src/components/Avatar";
import { AppearanceRow } from "@/src/components/AppRows";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { useSettingsSearch } from "@/src/components/SettingsKit";
import { t, useLang } from "@/src/i18n";
import { laboCount, useLabo } from "@/src/labo";
import { NOTIF_PRESET_LABEL, notifPreset } from "@/src/notify";
import { PressableScale } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useNotifPrefs } from "@/src/usePhone";

export default function Settings() {
  const appUpdate = useAppUpdate();
  useLang();
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const { data: acc } = useAccount();
  const { data: st, isError: stErr } = useServerStatus();
  const { data: screens = [] } = useMyDevices();
  const { prefs } = useNotifPrefs();
  const [labo] = useLabo();
  const live = st?.live;
  const search = useSettingsSearch();
  const m = useMetro();
  const places = m.device?.places?.length ?? 0;

  const preset = prefs ? notifPreset(prefs) : "normal";
  const nLabo = laboCount(labo);

  const beta = useBetaToken();
  // V13 : l'état de la bêta auprès du serveur (après une réinstallation, le compte de l'organisateur la retrouve)
  const betaState = useQuery({ queryKey: ["beta-state", "settings"], queryFn: fetchBeta, staleTime: 5 * 60_000, retry: false });
  return (
    <SubPage title="Réglages" back="Accueil" testID="settings-screen">
      {/* chercher un réglage, des deux côtés : un mot suffit (« alarme », « nuit », « police », « WhatsApp »…) */}
      {search.field}
      {search.results ?? (
        <>
          {/* Compte */}
          <PressableScale testID="row-account" onPress={() => router.push("/reglages/compte")} scaleTo={0.98} style={[s.account, { backgroundColor: g.card }]}>
            {acc ? (
              <Avatar acc={acc} size={52} />
            ) : (
              <View style={[s.avatar, { backgroundColor: colors.surfaceTertiary }]}>
                <Lucide name="user-round" size={26} color={colors.muted} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.accName} numberOfLines={1}>
                {acc ? acc.name || acc.email : "Se connecter"}
              </Text>
              <Text style={s.accSub} numberOfLines={2}>
                {acc ? t(`Compte, ${screens.length} écrans et partage`) : t("Vos lieux et vos écrans sur tous vos appareils")}
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.border} />
          </PressableScale>
          {/* V11 (D13 · D16, maquette « reglages-v11 ») : quatre familles courtes, chaque réglage à un seul endroit */}
          <Group title="Mes transports" footer={live === false ? "Les minutes affichées sont inventées : touchez Horaires pour voir pourquoi et comment corriger." : undefined}>
            <Row testID="row-places" icon="map-pin" tint={TINT.teal} label="Mes lieux" value={places ? `${places}` : undefined} onPress={() => router.push("/departs")} />
            <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" value={preset ? NOTIF_PRESET_LABEL[preset] : "Sur mesure"} onPress={() => router.push("/reglages/notifications")} />
            <Row
              testID="row-server"
              icon="map"
              tint={TINT.orange}
              label="Horaires"
              value={stErr ? "Injoignable" : st ? (live ? "À jour" : "Démo") : "…"}
              onPress={() => router.push("/reglages/donnees")}
            />
            {/* 9/12 (Malo) : les widgets servent aux transports autant qu'à l'appli ; ici, la partie courte */}
            <Row testID="row-widgets" icon="layout-dashboard" tint={TINT.indigo} label="Widgets" onPress={() => router.push("/widgets")} />
            <Row testID="row-house" icon="house" tint={TINT.orange} label="La maison" onPress={() => router.push("/reglages/maison" as any)} />
            <Row testID="row-map" icon="map" tint={TINT.green} label="Carte" onPress={() => router.push("/reglages/carte" as any)} />
          </Group>

          <Group title="Mon écran">
            <Row testID="row-screens" icon="monitor" tint={TINT.blue} label="Mes écrans" value={`${screens.length}`} onPress={() => router.push("/reglages/objets")} />
            <Row testID="elsewhere-screen-settings" icon="rectangle-horizontal" tint={TINT.gray} label="Réglages de l’écran" onPress={() => router.push("/mon-ecran")} />
          </Group>

          <Group title="L’appli">
            {/* V13, point 7 : toute l'appli sans réseau (la carte gardée, ce qui attend d'être envoyé) */}
            <Row testID="row-offline" icon="wifi-off" tint={TINT.gray} label="Hors ligne" onPress={() => router.push("/reglages/hors-ligne" as any)} />
            <AppearanceRow />
            {/* V11 (maquettes des réglages) : la langue et l'accessibilité, chacune sa ligne */}
            <Row testID="row-accessibility" icon="accessibility" tint={TINT.blue} label="Accessibilité" onPress={() => router.push("/reglages/accessibilite")} />
            <Row
              testID="row-labo"
              icon="flask-conical"
              tint={TINT.purple}
              label="Labo"
              value={nLabo ? t(nLabo > 1 ? `${nLabo} allumées` : "1 allumée") : undefined}
              right={
                <View style={s.betaRow}>
                  <View style={[s.beta, { backgroundColor: TINT.purple + "22" }]}>
                    <Text style={[s.betaText, { color: TINT.purple }]}>BÊTA</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.border} />
                </View>
              }
              onPress={() => router.push("/reglages/labo")}
            />
            {/* V13 : les outils des testeurs (bêta, serveur, carte) : seulement pour la bêta */}
            {beta || betaState.data?.member || betaState.data?.admin ? (
              <Row testID="row-developpeur" icon="wrench" tint={TINT.gray} label="Développeur" onPress={() => router.push("/reglages/developpeur" as any)} />
            ) : null}
          </Group>

          {/* V12 : Nouveautés et Aide et infos laissent place à une seule ligne, À propos (elles sont dedans) */}
          <Group>
            <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={`${INTERFACE_NAME} ${(CHANGELOG[0]?.version ?? "").split(".")[0]}`} badge={appUpdate.state === "available" || appUpdate.state === "ready" ? 1 : undefined} onPress={() => router.push("/reglages/apropos")} />
          </Group>
          {/* V12 (point 23, choix 2) : la signature, deux petites lignes grises : la fin de la page se voit */}
          <View style={s.sign} testID="settings-signature">
            <Text style={s.signText}>{`OptiGo ${INTERFACE_NAME} ${Constants.expoConfig?.version ?? ""}${beta ? ` · ${t("bêta")}` : ""}`}</Text>
            <Text style={s.signText}>{t("Fait à Paris, pour les quais du monde entier")}</Text>
          </View>
        </>
      )}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  account: { marginTop: 16, borderRadius: 22, padding: 14, flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  accName: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  accSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  sign: { alignItems: "center", marginTop: 16, gap: 2 },
  signText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, textAlign: "center" },
  betaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  beta: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  betaText: { fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.5 },
}));
