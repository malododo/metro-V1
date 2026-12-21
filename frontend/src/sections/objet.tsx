// Réglages de l'écran › L'objet : son état (connexion, batterie, version et mise à jour par le Wi‑Fi), puis la batterie,
// le code PIN et le bouton en sous-pages, et le programme à téléverser.
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/src/components/TText";

import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

function ago(iso: string | null | undefined) {
  if (!iso) return "Jamais connecté";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "À l’instant";
  if (m < 60) return `Il y a ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `Il y a ${h} h` : `Il y a ${Math.floor(h / 24)} j`;
}

export default function DeviceSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const d = m.device;
  const vd = m.v?.device;
  const cur = d?.firmware_version ?? null;
  const latest = d?.firmware_latest ?? null;
  const newer = latest != null && (cur == null || cur < latest);
  const pending = !!d?.firmware_update && newer;
  const status = !vd?.paired ? "Pas encore relié" : vd.online === false ? "Hors ligne" : vd.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté";

  const level = d?.battery_level ?? null;
  const online = !!vd?.paired && vd.online !== false && vd.wifi_ok !== false;
  const dot = !vd?.paired ? TINT.orange : online ? TINT.green : TINT.gray;

  // V11 (maquettes des réglages) : une carte d'état (connexion, batterie, version, mise à jour), puis les sous-pages.
  // Le code d'appairage et le QR code sont dans Famille et partage (plus de doublon ici).
  return (
    <SubPage title="L’objet" testID="settings-device-page">
      <View style={[s.card, { backgroundColor: g.card }]} testID="device-status">
        <View style={s.top}>
          <View style={[s.dot, { backgroundColor: dot }]} />
          <Text style={s.status}>{t(status)}</Text>
          {vd?.paired ? <Text style={s.ago}>{t(ago(vd?.last_seen ?? d?.last_seen))}</Text> : null}
        </View>
        {/* V14 (UX-04, maquette 4B) : la bulle Batterie · Version seulement une fois l'objet relié (plus de tirets seuls) ;
            le bouton n'apparaît que s'il y a quelque chose à faire : installer le programme ou mettre à jour */}
        {vd?.paired ? <View style={s.stats}>
          <View style={s.stat}>
            <Text style={s.statValue}>{level != null ? `${level} %` : "—"}</Text>
            <Text style={s.statLabel}>{t("Batterie")}</Text>
          </View>
          <View style={[s.sep, { backgroundColor: colors.divider }]} />
          <View style={s.stat}>
            <Text style={s.statValue}>{pending ? `${cur ?? "—"} → ${latest}` : `${cur ?? "—"}`}</Text>
            <Text style={s.statLabel}>{t(pending ? "À la prochaine connexion" : newer || latest == null ? "Version" : "À jour")}</Text>
          </View>
        </View> : null}
        {!vd?.paired ? (
          <PrimaryButton testID="device-install" label={t("Installer le programme")} onPress={() => router.push("/reglages/installer" as any)} />
        ) : newer && !pending ? (
          <PrimaryButton testID="firmware-update" label={`${t("Mettre à jour vers la version")} ${latest}`} onPress={() => m.patchDevice({ firmware_update: true }, { firmware_update: true })} />
        ) : null}
        {pending ? (
          <Pressable testID="firmware-cancel" onPress={() => m.patchDevice({ firmware_update: false }, { firmware_update: false })} style={[s.cancel, { backgroundColor: g.page }]}>
            <Text style={[s.cancelText, { color: colors.error }]}>{t("Annuler la mise à jour")}</Text>
          </Pressable>
        ) : null}
      </View>

      <Group>
        <Row testID="device-battery" icon="battery-medium" tint={TINT.green} label="Batterie" onPress={() => router.push("/reglages/batterie")} />
        <Row testID="device-pin" icon="lock" tint={TINT.gray} label="Code PIN" value={d?.pin_set ? "Activé" : "Non"} onPress={() => router.push("/reglages/code")} />
        <Row testID="device-button" icon="circle-dot" tint={TINT.orange} label="Le bouton" onPress={() => router.push("/reglages/bouton" as any)} />
      </Group>

      <Group>
        {/* 9/12 (maquette validée) : une sous-page pas à pas remplace le simple fichier « Programme à téléverser » */}
        <Row
          testID="download-esp32-sketch-button"
          icon="cpu"
          tint={TINT.indigo}
          label="Installer le programme"
          sub="Pas à pas · environ 10 min"
          onPress={() => router.push("/reglages/installer" as any)}
        />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginTop: 16, borderRadius: radii.card, padding: 16, gap: 16 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: radii.round },
  status: { flex: 1, fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  ago: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  stats: { flexDirection: "row" },
  stat: { flex: 1, alignItems: "center", gap: 3 },
  statValue: { fontFamily: fonts.bold, fontSize: fs.title, color: c.onSurface },
  statLabel: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  sep: { width: StyleSheet.hairlineWidth },
  help: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 23, color: c.onSurface },
  cancel: { height: 46, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  cancelText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
