// Réglages (roue crantée de l'accueil) : ceux de l'appli seulement — compte, apparence, langue, notifications, widgets,
// mes écrans, horaires, confidentialité, nouveautés, aide. Ce que montre l'objet se règle depuis l'accueil (« Écran »).
import Lucide from "@react-native-vector-icons/lucide";
import { resetTips } from "@/src/components/Tip";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { useServerStatus, useMyDevices } from "@/src/api";
import { useAccount } from "@/src/account";
import { BOARD_SHOWS, useBoardOpts } from "@/src/components/Board";
import { Avatar } from "@/src/components/Avatar";
import { AppearanceRow, IconRow } from "@/src/components/AppRows";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { getLangPref, LANG_LABEL, t, useLang } from "@/src/i18n";
import { searchSettings } from "@/src/settingsIndex";
import { PressableScale } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function Settings() {
  useLang();
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const { data: acc } = useAccount();
  const [board] = useBoardOpts();
  const { data: st, isError: stErr } = useServerStatus();
  const { data: screens = [] } = useMyDevices();
  const live = st?.live;
  const [q, setQ] = useState("");
  const found = searchSettings(q, t);

  return (
    <SubPage title="Réglages" back="Accueil" testID="settings-screen">
      {/* chercher un réglage : un mot suffit (« réveil », « WhatsApp », « police »…) */}
      <View style={[s.search, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name="search" size={17} color={colors.muted} />
        <TextInput
          testID="settings-search"
          value={q}
          onChangeText={setQ}
          placeholder="Rechercher un réglage"
          placeholderTextColor={colors.muted}
          style={s.searchInput}
          returnKeyType="search"
          autoCorrect={false}
        />
        {q ? (
          <Pressable onPress={() => setQ("")} hitSlop={10} testID="settings-search-clear">
            <Lucide name="circle-x" size={17} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {q.trim() ? (
        <Group title={found.length ? undefined : "Aucun réglage"} footer={found.length ? undefined : "Essayez un autre mot : réveil, Maison, photo, WhatsApp…"}>
          {found.map((e) => (
            <Row key={e.go} testID={`found-${e.go}`} icon={e.icon} tint={e.tint} label={e.label} sub={e.where} onPress={() => (setQ(""), router.push(e.go as any))} />
          ))}
        </Group>
      ) : (
      <>
      <PressableScale testID="row-account" onPress={() => router.push("/reglages/compte")} scaleTo={0.98} style={[s.account, { backgroundColor: g.card }]}>
        {acc ? (
          <Avatar acc={acc} size={60} />
        ) : (
          <View style={[s.avatar, { backgroundColor: colors.surfaceTertiary }]}>
            <Lucide name="user-round" size={30} color={colors.muted} />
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

      <Group title="Appli">
        <AppearanceRow />
        <IconRow />
        <Row testID="row-language" icon="languages" tint={TINT.blue} label="Langue" value={getLangPref() === "auto" ? t("Automatique") : LANG_LABEL[getLangPref()]} onPress={() => router.push("/reglages/langue")} />
        <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" onPress={() => router.push("/reglages/notifications")} />
        <Row testID="row-widgets" icon="layout-dashboard" tint={TINT.indigo} label="Widgets" value="Écran d’accueil" onPress={() => router.push("/widgets")} />
        <Row testID="row-board" icon="tablet" tint={TINT.teal} label="Mode tableau" value={BOARD_SHOWS.find((o) => o.value === board.show)?.label ?? ""} onPress={() => router.push("/reglages/tableau")} />
      </Group>

      <Group title="Objets">
        <Row testID="row-screens" icon="monitor-smartphone" tint={TINT.blue} label="Mes écrans" value={`${screens.length}`} onPress={() => router.push("/reglages/objets")} />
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

      <Group footer="Ce que montre l’objet (transport, horloge, Maison, réveils, son, batterie…) se règle depuis l’accueil.">
        <Row testID="row-whats-new" icon="sparkles" tint={TINT.pink} label="Nouveautés" value="9.0" onPress={() => router.push("/reglages/nouveautes")} />
        <Row testID="row-tutorial" icon="graduation-cap" tint={TINT.green} label="Revoir la présentation" onPress={() => resetTips().then(() => router.push("/tutoriel"))} />
        <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={Constants.expoConfig?.version ?? ""} onPress={() => router.push("/reglages/apropos")} />
      </Group>
      </>
      )}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  search: { marginTop: 14, height: 40, borderRadius: 12, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface, paddingVertical: 0 },
  account: { marginTop: 16, borderRadius: 16, padding: 14, flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.semibold, fontSize: 22, color: c.onBrandPrimary },
  accName: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  accSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
}));
