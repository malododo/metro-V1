import Lucide from "@react-native-vector-icons/lucide";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Share, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { addMember, BACKEND, BatteryDisplay, joinDevice, Member, ProfileKey, removeMember, updateDevice, useDevice } from "@/src/api";
import { storage } from "@/src/utils/storage";
import { useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { PressableScale, Segmented, StepNav, Toggle } from "@/src/components/ui";
import { startDraft } from "@/src/draft";
import { fonts, makeStyles, setThemePreference, ThemePreference, useTheme, useThemePreference } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function Settings() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: device } = useDevice();
  const g = useGrouped();
  const metro = useMetro();
  const pref = useThemePreference();
  const [copied, setCopied] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const code = device?.device_id ?? "——————";
  const [myName, setMyName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [familyMsg, setFamilyMsg] = useState<string | null>(null);
  const members: Member[] = device?.members ?? [];

  // Partage avec la famille : on envoie le code ; l'autre téléphone le saisit dans « Rejoindre un objet »
  const shareCode = async () => {
    const name = myName.trim() || "Moi";
    await storage.setItem("member_name", name);
    await addMember(name).catch(() => undefined);
    await Share.share({
      message: `Rejoins notre écran Quai d’heure : ouvre l’app Quai d’heure > Réglages > Rejoindre un objet, puis saisis le code ${code}.`,
    }).catch(() => undefined);
  };
  const join = async () => {
    setFamilyMsg(null);
    try {
      const name = myName.trim() || "Moi";
      await storage.setItem("member_name", name);
      await joinDevice(joinCode, name);
      setJoinCode("");
      setFamilyMsg("Vous réglez maintenant cet objet.");
      router.replace("/dashboard");
    } catch {
      setFamilyMsg("Code introuvable. Vérifiez les 6 caractères.");
    }
  };

  const copy = async () => {
    await Clipboard.setStringAsync(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const edit = (k: ProfileKey) => {
    startDraft(k, device?.profiles[k]);
    router.push(`/setup/address?profile=${k}`);
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top, backgroundColor: g.page }]} testID="settings-screen">
      <StepNav />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Text style={s.title}>Réglages</Text>

        <Text style={s.section}>Code d’appairage</Text>
        <View style={[s.card, { backgroundColor: g.card }]}>
          <View style={s.codeRow}>
            <Text style={s.code} testID="pairing-code">
              {code}
            </Text>
            <PressableScale testID="copy-pairing-code-button" style={s.copyBtn} onPress={copy}>
              <Lucide name={copied ? "check" : "copy"} size={18} color={colors.onBrandPrimary} />
              <Text style={s.copyText}>{copied ? "Copié" : "Copier"}</Text>
            </PressableScale>
          </View>
        </View>
        <Text style={s.help}>Saisissez ce code sur votre écran Quai d’heure pour l’appairer. L’écran lit :</Text>
        <Text style={s.url} selectable testID="display-endpoint">
          {`${BACKEND}/api/display/${code}`}
        </Text>

        <PressableScale
          testID="settings-customize-screen-button"
          style={s.sketchBtn}
          onPress={() => router.push("/screen-editor")}
        >
          <Lucide name="layout-grid" size={18} color={colors.brandPrimary} />
          <Text style={s.sketchText}>Personnaliser l’écran</Text>
        </PressableScale>
        <PressableScale
          testID="download-esp32-sketch-button"
          style={s.sketchBtn}
          onPress={() => WebBrowser.openBrowserAsync(`${BACKEND}/api/esp32/sketch/${code}`)}
        >
          <Lucide name="cpu" size={18} color={colors.brandPrimary} />
          <Text style={s.sketchText}>Code ESP32 prêt à flasher</Text>
        </PressableScale>
        <Text style={s.help}>
          Code et adresse déjà remplis. Au premier démarrage, rejoignez le Wi‑Fi « Quai-dheure » depuis votre téléphone pour connecter l’écran. Téléversez avec Arduino IDE (écran Waveshare 7,5&quot; V2).
        </Text>

        <Text style={s.section}>Apparence</Text>
        <Segmented<ThemePreference>
          testID="theme-preference"
          value={pref}
          onChange={setThemePreference}
          options={[
            { value: "auto", label: "Auto" },
            { value: "light", label: "Clair" },
            { value: "dark", label: "Sombre" },
          ]}
        />

        <Text style={s.section}>Batterie sur l’écran de l’objet</Text>
        <Segmented<BatteryDisplay>
          testID="battery-display"
          value={device?.battery_display ?? "always"}
          onChange={metro.setBatteryDisplay}
          options={[
            { value: "always", label: "Toujours" },
            { value: "low", label: "Si faible" },
            { value: "never", label: "Jamais" },
          ]}
        />

        <Text style={s.section}>Bascule Domicile / Travail</Text>
        <View style={[s.card, { backgroundColor: g.card }]}>
          <View style={[s.row, s.rowDivider]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.rowLabel}>Bascule automatique</Text>
              <Text style={s.rowSub}>L’écran affiche Travail sur cette plage, en semaine</Text>
            </View>
            <Toggle
              testID="auto-switch-toggle"
              value={!!device?.auto_switch}
              onChange={(v) => updateDevice({ auto_switch: v }).catch(() => {})}
            />
          </View>
          <PressableScale testID="auto-switch-hours-row" style={[s.row, { justifyContent: "space-between" }]} onPress={() => setSwitchOpen(true)}>
            <Text style={s.rowLabel}>Horaires Travail</Text>
            <Text style={s.rowSub} testID="auto-switch-hours-value">
              {device?.work_start ?? "17:00"}–{device?.work_end ?? "20:00"}
            </Text>
          </PressableScale>
        </View>

        <Text style={s.section}>Partager avec la famille</Text>
        <View style={[s.card, { backgroundColor: g.card }]} testID="family-card">
          <View style={[s.row, s.rowDivider]}>
            <Text style={s.rowLabel}>Votre prénom</Text>
            <TextInput
              testID="family-name-input"
              value={myName}
              onChangeText={(t: string) => setMyName(t.slice(0, 30))}
              placeholder="Pour que les autres vous reconnaissent"
              placeholderTextColor={colors.muted}
              style={s.input}
            />
          </View>
          {members.map((m) => (
            <View key={m.name} style={[s.row, s.rowDivider]} testID={`family-member-${m.name}`}>
              <Lucide name="smartphone" size={18} color={colors.muted} />
              <Text style={[s.rowLabel, { flex: 1 }]}>{m.name}</Text>
              <PressableScale testID={`family-remove-${m.name}`} onPress={() => removeMember(m.name).catch(() => undefined)} hitSlop={8}>
                <Text style={[s.rowSub, { color: colors.error }]}>Retirer</Text>
              </PressableScale>
            </View>
          ))}
          <PressableScale testID="family-share-button" style={[s.row, s.rowDivider]} onPress={shareCode}>
            <Lucide name="share" size={18} color={colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={s.rowLabel}>Inviter quelqu’un</Text>
              <Text style={s.rowSub}>Envoie le code {code} : il pourra régler l’écran, les réveils et le message</Text>
            </View>
          </PressableScale>
          <View style={s.row}>
            <TextInput
              testID="family-join-input"
              value={joinCode}
              onChangeText={(t: string) => setJoinCode(t.toUpperCase().slice(0, 6))}
              placeholder="Code reçu (6 caractères)"
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              style={[s.input, { textAlign: "left", marginLeft: 0 }]}
            />
            <PressableScale testID="family-join-button" style={[s.copyBtn, joinCode.length !== 6 && { opacity: 0.4 }]} disabled={joinCode.length !== 6} onPress={join}>
              <Text style={s.copyText}>Rejoindre</Text>
            </PressableScale>
          </View>
        </View>
        {familyMsg ? <Text style={s.help} testID="family-message">{familyMsg}</Text> : null}
        <Text style={s.help}>
          Rejoindre un objet remplace celui de ce téléphone. Toute personne qui a le code peut régler l’objet : ne le partagez qu’avec vos proches.
        </Text>

        <Text style={s.section}>Trajets</Text>
        <View style={[s.card, { backgroundColor: g.card }]}>
          {(["home", "work"] as ProfileKey[]).map((k, i) => {
            const p = device?.profiles[k];
            return (
              <PressableScale key={k} testID={`edit-journey-${k}`} style={[s.row, i === 0 && s.rowDivider]} onPress={() => edit(k)}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.rowLabel}>{k === "home" ? "Domicile" : "Travail"}</Text>
                  <Text style={s.rowSub} numberOfLines={1}>
                    {p?.station ? `${p.station.name} · ${p.address?.label ?? ""}` : "Non configuré"}
                  </Text>
                </View>
                <Lucide name="chevron-right" size={16} color={colors.muted} />
              </PressableScale>
            );
          })}
        </View>
      </ScrollView>
      <QuietHoursSheet
        visible={switchOpen}
        title="Horaires Travail"
        description="Les jours de semaine (hors jours fériés), l’écran montre le trajet Travail sur cette plage, puis revient à Domicile."
        start={device?.work_start ?? "17:00"}
        end={device?.work_end ?? "20:00"}
        onClose={() => setSwitchOpen(false)}
        onSave={(a, b) => {
          setSwitchOpen(false);
          updateDevice({ work_start: a, work_end: b }).catch(() => {});
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 24, gap: 8 },
  title: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 41, letterSpacing: -1.1, color: c.onSurface, marginBottom: 16 },
  section: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  codeRow: { height: 76, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  code: { fontFamily: fonts.semibold, fontSize: 30, letterSpacing: 6, color: c.onSurface },
  copyBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: c.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  copyText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onBrandPrimary },
  help: { paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  sketchBtn: {
    height: 52,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  sketchText: { fontFamily: fonts.semibold, fontSize: 17, color: c.brandPrimary },
  url: { paddingHorizontal: 16, fontFamily: fonts.medium, fontSize: 12, color: c.onSurface },
  row: { minHeight: 60, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  input: { flex: 1, marginLeft: 12, textAlign: "right", fontFamily: fonts.regular, fontSize: 16, color: c.onSurface, minHeight: 44 },
}));
