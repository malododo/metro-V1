// Réglages du téléphone (roue crantée de l'accueil) : l'appli et ce téléphone, jamais ce que fait l'objet.
// 10.0 : rangés en un seul endroit, sans doublon — le Compte en tête, puis Téléphone (notifications, widgets, mode
// tableau, suivre le réveil du téléphone), Appli (apparence, icône, langue, accessibilité), Données (horaires, confidentialité), Labo, et en bas
// Nouveautés, la présentation, l'Aide et À propos. Ce que fait l'objet se règle dans « Réglages de l'écran »
// (app/mon-ecran.tsx). La recherche trouve un réglage des deux côtés et dit où il est rangé.
// Le test frontend/scripts/check-settings.js échoue si une même page est listée ici et dans Réglages de l'écran.
import Lucide from "@react-native-vector-icons/lucide";
import { resetTips } from "@/src/components/Tip";
import Constants from "expo-constants";
import { useAppUpdate } from "@/src/appUpdates";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { useServerStatus, useMyDevices } from "@/src/api";
import { useAccount } from "@/src/account";
import { useA11y } from "@/src/a11y";
import { BOARD_SHOWS, useBoardOpts } from "@/src/components/Board";
import { Avatar } from "@/src/components/Avatar";
import { AppearanceRow, IconRow } from "@/src/components/AppRows";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { useSettingsSearch } from "@/src/components/SettingsKit";
import { CHANGELOG } from "@/src/changelog";
import { getLangPref, LANG_LABEL, t, useLang } from "@/src/i18n";
import { laboCount, useLabo } from "@/src/labo";
import { NOTIF_PRESET_LABEL, notifPreset } from "@/src/notify";
import { PressableScale } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useNotifPrefs } from "@/src/usePhone";
import { followAvailable } from "@/src/phoneAlarm";
import { useShortcuts } from "@/src/shortcuts";

export default function Settings() {
  const appUpdate = useAppUpdate();
  useLang();
  const s = useStyles();
  const g = useGrouped();
  const [shortcuts] = useShortcuts();
  const router = useRouter();
  const { colors } = useTheme();
  const { data: acc } = useAccount();
  const [board] = useBoardOpts();
  const { data: st, isError: stErr } = useServerStatus();
  const { data: screens = [] } = useMyDevices();
  const { prefs } = useNotifPrefs();
  const [a11y] = useA11y();
  const [labo] = useLabo();
  const live = st?.live;
  const search = useSettingsSearch();

  const preset = prefs ? notifPreset(prefs) : "normal";
  const a11yOn = [a11y.bigText && "Gros texte", a11y.contrast && "Contraste", a11y.reduceMotion && "Animations réduites"].filter(Boolean) as string[];
  const nLabo = laboCount(labo);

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
                {acc ? `${acc.email} · ${t("compte, écrans et partage")}` : "Retrouvez vos écrans sur un autre téléphone et partagez-les"}
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.border} />
          </PressableScale>
          <Group>
            <Row testID="row-screens" icon="monitor-smartphone" tint={TINT.blue} label="Mes écrans" value={`${screens.length}`} onPress={() => router.push("/reglages/objets")} />
          </Group>

          <Group title="Téléphone">
            <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" value={preset ? NOTIF_PRESET_LABEL[preset] : "Sur mesure"} onPress={() => router.push("/reglages/notifications")} />
            <Row testID="row-shortcuts" icon="layout-grid" tint={TINT.indigo} label="Raccourcis" value={`${shortcuts.length}`} onPress={() => router.push("/reglages/raccourcis")} />
            <Row testID="row-widgets" icon="layout-dashboard" tint={TINT.indigo} label="Widgets" value="Écran d’accueil" onPress={() => router.push("/widgets")} />
            <Row testID="row-map" icon="map" tint={TINT.green} label="Carte" sub="Précharger ma région" onPress={() => router.push("/reglages/carte")} />
            <Row testID="row-board" icon="tablet" tint={TINT.teal} label="Mode tableau" sub={BOARD_SHOWS.find((o) => o.value === board.show)?.label ?? undefined} onPress={() => router.push("/reglages/tableau")} />
            {followAvailable() ? (
              <Row testID="row-phone-alarm" icon="alarm-clock" tint={TINT.orange} label="Suivre le réveil du téléphone" onPress={() => router.push("/reglages/reveil-telephone")} />
            ) : null}
          </Group>

          <Group title="Appli">
            <AppearanceRow />
            <IconRow />
            <Row testID="row-language" icon="languages" tint={TINT.blue} label="Langue" value={getLangPref() === "auto" ? t("Automatique") : LANG_LABEL[getLangPref()]} onPress={() => router.push("/reglages/langue")} />
            <Row testID="row-accessibility" icon="accessibility" tint={TINT.blue} label="Accessibilité" value={a11yOn.length ? a11yOn.map((x) => t(x)).join(", ") : undefined} onPress={() => router.push("/reglages/accessibilite")} />
          </Group>

          <Group title="Données" footer={live === false ? "Les minutes affichées sont inventées : touchez Horaires pour voir pourquoi et comment corriger." : undefined}>
            <Row
              testID="row-server"
              icon={live ? "radio-tower" : "flask-conical"}
              tint={live ? TINT.green : live === false ? TINT.orange : TINT.gray}
              label="Horaires"
              value={stErr ? "Injoignable" : st ? (live ? "Temps réel" : "Démo") : "…"}
              onPress={() => router.push("/reglages/serveur")}
            />
            <Row testID="row-privacy" icon="hand" tint={TINT.teal} label="Confidentialité" onPress={() => router.push("/reglages/confidentialite")} />
          </Group>

          <Group title="Labo" footer="Les fonctions en test. Elles peuvent buguer : chacune s’allume à part.">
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
          </Group>

          <Group>
            <Row testID="row-whats-new" icon="sparkles" tint={TINT.pink} label="Nouveautés" value={CHANGELOG[0]?.version ?? ""} onPress={() => router.push("/reglages/nouveautes")} />
            <Row testID="row-tutorial" icon="graduation-cap" tint={TINT.green} label="Revoir la présentation" onPress={() => resetTips().then(() => router.push("/tutoriel"))} />
            <Row testID="row-help" icon="life-buoy" tint={TINT.green} label="Aide" onPress={() => router.push("/reglages/aide")} />
            {/* V10, point 8 bis : comme Général › Mise à jour logicielle sur iPhone ; pastille quand une mise à jour attend */}
            <Row testID="row-app-update" icon="download" tint={TINT.gray} label="Mise à jour de l’appli" badge={appUpdate.state === "available" || appUpdate.state === "ready" ? 1 : undefined} onPress={() => router.push("/reglages/mise-a-jour")} />
            <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={Constants.expoConfig?.version ?? ""} onPress={() => router.push("/reglages/apropos")} />
          </Group>

          {/* l'autre endroit : ce que fait l'objet (un lien, jamais une copie) */}
          <Group footer="Ce que fait l’objet (réveils, veille et nuit, son, photo, batterie…) se règle à part, depuis la partie Écran de l’accueil.">
            <Row testID="elsewhere-screen-settings" icon="monitor" tint={TINT.gray} label="Réglages de l’écran" onPress={() => router.push("/mon-ecran")} />
          </Group>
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
  betaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  beta: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  betaText: { fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.5 },
}));
