// Réglages du téléphone (roue crantée de l'accueil) : l'appli et ce téléphone, jamais ce que fait l'objet.
// V10 (version B, comme Réglages de l'écran) : le Compte en tête (compte, écrans, partage), puis six lignes, chacune
// une page réunie — Alertes (notifications + réveil du téléphone), Widgets et tableau, Apparence (thème, police,
// couleur, icône), Langue, Accessibilité, Horaires et carte (V11 ; la confidentialité est dans Aide et infos), Labo, Aide
// et infos (mise à jour, nouveautés, aide, présentation, à propos). La recherche trouve un réglage des deux côtés.
// Le test frontend/scripts/check-settings.js échoue si une même page est listée ici et dans Réglages de l'écran.
import Lucide from "@react-native-vector-icons/lucide";
import { useAppUpdate } from "@/src/appUpdates";
import { useBetaToken } from "@/src/beta";
import { useShowAdmin } from "@/src/adminView";
import { useNetDown } from "@/src/netState";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { usePendingWrites, useServerStatus, useMyDevices } from "@/src/api";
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
import { isWeb } from "@/src/web";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useNotifPrefs } from "@/src/usePhone";
import { APP_NAME, VERSION } from "@/src/version";

// V13 (10/12) : l'étiquette « ADMIN » des lignes de l'organisateur (avec le chevron, comme « BÊTA » de Labo)
function AdminTag() {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.betaRow}>
      <View style={s.adm}>
        <Text style={s.admText}>ADMIN</Text>
      </View>
      <Lucide name="chevron-right" size={18} color={colors.chevron} />
    </View>
  );
}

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
  const showAdmin = useShowAdmin();
  const netDown = useNetDown();
  const pending = usePendingWrites();
  // V13 (10/12) : le bandeau d'un souci, en haut, seulement quand il y en a un
  const trouble = netDown
    ? { icon: "wifi-off", title: "Hors ligne", sub: pending ? t(pending > 1 ? `${pending} envois attendent le réseau · horaires prévus` : "1 envoi attend le réseau · horaires prévus") : t("Les minutes viennent des horaires prévus"), to: "/reglages/hors-ligne" }
    : stErr
      ? { icon: "cloud-off", title: "Serveur injoignable", sub: t("Les minutes viennent des horaires prévus"), to: "/reglages/donnees" }
      : live === false
        ? { icon: "triangle-alert", title: "Horaires en démo", sub: t("Les minutes affichées sont inventées : touchez pour voir pourquoi."), to: "/reglages/donnees" }
        : null;
  return (
    <SubPage title="Réglages" back="Accueil" testID="settings-screen">
      {/* chercher un réglage, des deux côtés : un mot suffit (« alarme », « nuit », « police », « WhatsApp »…) */}
      {search.field}
      {search.results ?? (
        <>
          {trouble ? (
            <PressableScale testID="settings-trouble" onPress={() => router.push(trouble.to as any)} scaleTo={0.98} style={[s.trouble, { backgroundColor: g.card }]}>
              <View style={[s.troubleIcon, { backgroundColor: TINT.orange }]}>
                <Lucide name={trouble.icon as any} size={17} color={ink.white} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.troubleTitle}>{t(trouble.title)}</Text>
                <Text style={s.accSub} numberOfLines={2}>{trouble.sub}</Text>
              </View>
              <Lucide name="chevron-right" size={18} color={colors.chevron} />
            </PressableScale>
          ) : null}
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
                {acc ? screens.length > 1 ? t(`Compte, ${screens.length} écrans et partage`) : t("Compte, écran et partage") : t("Vos lieux et vos écrans sur tous vos appareils")}
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.chevron} />
          </PressableScale>
          {/* V13 (10/12, maquettes v13-reglages-4 et 5, validées) : 10 lignes pour tout le monde ; Horaires et Développeur
              seulement pour l'organisateur, « Vue admin » allumée (Réglages › Compte). Un état (hors ligne, horaires en démo,
              serveur injoignable) n'a plus sa ligne : un bandeau en haut, seulement quand il le faut. */}
          <Group title="Mes transports">
            <Row testID="row-places" icon="map-pin" tint={TINT.teal} label="Mes lieux" value={places ? `${places}` : undefined} onPress={() => router.push("/departs")} />
            <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" value={preset ? NOTIF_PRESET_LABEL[preset] : "Sur mesure"} onPress={() => router.push("/reglages/notifications")} />
            <Row testID="row-map" icon="map" tint={TINT.green} label="Carte" onPress={() => router.push("/reglages/carte" as any)} />
            <Row testID="row-house" icon="house" tint={TINT.orange} label="La maison" onPress={() => router.push("/reglages/maison" as any)} />
            {showAdmin ? (
              <Row
                testID="row-server"
                icon="map"
                tint={TINT.orange}
                label="Horaires"
                value={stErr ? "Injoignable" : st ? (live ? "À jour" : "Démo") : "…"}
                right={<AdminTag />}
                onPress={() => router.push("/reglages/donnees")}
              />
            ) : null}
          </Group>

          {/* V13 (10/12) : seule ligne de son groupe, et importante : un peu plus haute (62 au lieu de 48), moins que le Compte */}
          <Group title="Mon écran">
            <PressableScale testID="row-screens" onPress={() => router.push("/reglages/objets")} scaleTo={0.99} style={s.screensRow}>
              <View style={[s.screensIcon, { backgroundColor: TINT.blue }]}>
                <Lucide name="monitor" size={19} color={ink.white} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.screensLabel}>{t("Mes écrans")}</Text>
                {screens.length ? <Text style={s.screensSub} numberOfLines={1}>{screens.map((d) => d.name).join(" · ")}</Text> : null}
              </View>
              <Text style={s.screensValue}>{`${screens.length}`}</Text>
              <Lucide name="chevron-right" size={18} color={colors.chevron} />
            </PressableScale>
          </Group>

          <Group title="L’appli">
            <AppearanceRow />
            {/* V11 (maquettes des réglages) : la langue et l'accessibilité, chacune sa ligne */}
            <Row testID="row-accessibility" icon="accessibility" tint={TINT.blue} label="Accessibilité" onPress={() => router.push("/reglages/accessibilite")} />
            {isWeb ? null : <Row testID="row-widgets" icon="layout-dashboard" tint={TINT.indigo} label="Widgets" onPress={() => router.push("/widgets")} />}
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
                  <Lucide name="chevron-right" size={18} color={colors.chevron} />
                </View>
              }
              onPress={() => router.push("/reglages/labo")}
            />
            {showAdmin ? <Row testID="row-developpeur" icon="wrench" tint={TINT.gray} label="Développeur" right={<AdminTag />} onPress={() => router.push("/reglages/developpeur" as any)} /> : null}
          </Group>

          {/* V12 : Nouveautés et Aide et infos laissent place à une seule ligne, À propos (elles sont dedans) */}
          <Group>
            <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={VERSION} badge={appUpdate.state === "available" || appUpdate.state === "ready" ? 1 : undefined} onPress={() => router.push("/reglages/apropos")} />
          </Group>
          {/* V12 (point 23, choix 2) : la signature, deux petites lignes grises : la fin de la page se voit */}
          <View style={s.sign} testID="settings-signature">
            <Text style={s.signText}>{`${APP_NAME} ${VERSION}${beta ? ` · ${t("bêta")}` : ""}`}</Text>
            <Text style={s.signText}>{t("Fait à Paris, pour les quais du monde entier")}</Text>
          </View>
        </>
      )}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  account: { marginTop: 16, borderRadius: radii.card, padding: 14, flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  accName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  accSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted },
  sign: { alignItems: "center", marginTop: 16, gap: 2 },
  signText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, textAlign: "center" },
  betaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  beta: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  betaText: { fontFamily: fonts.semibold, fontSize: fs.small, letterSpacing: 0.5 },
  adm: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: "rgba(28,28,30,0.08)" },
  admText: { fontFamily: fonts.semibold, fontSize: fs.micro, letterSpacing: 0.5, color: c.muted },
  screensRow: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 14, paddingVertical: 9 },
  screensIcon: { width: 34, height: 34, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  screensLabel: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  screensSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  screensValue: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, marginRight: 4 },
  trouble: { marginTop: 16, borderRadius: radii.card, padding: 12, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  troubleIcon: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  troubleTitle: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
}));
