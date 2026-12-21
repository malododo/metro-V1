// 10.0 — « Signaler un souci » : une feuille réutilisable (Aide, Labo…). Le message, et au choix le journal de l'appli,
// le diagnostic du réveil et une capture d'écran. « Voir ce qui sera envoyé » montre le texte exact avant l'envoi.
// Envoi par la feuille de partage du téléphone (la capture suit dans une seconde feuille) ou par e-mail.
// Jamais joints : mot de passe, jeton, code de l'objet, adresse e-mail, lieux. scrub() efface en plus tout ce qui
// ressemble à une clé ou à une adresse dans ce que l'appli ajoute.
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import { Image } from "expo-image";
import * as Sharing from "expo-sharing";
import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, Text as RNText, Share, View } from "react-native";
import { captureScreen } from "react-native-view-shot";

import { getA11y } from "@/src/a11y";
import { Device, DashboardView, ServerStatus, useServerStatus } from "@/src/api";
import { Group, ToggleRow, TINT } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { LABO_FEATURES, laboOn } from "@/src/labo";
import { loadNotifPrefs, notificationsAllowed, notifPreset } from "@/src/notify";
import { alarmRules, followingPhone, lastPhoneSync, readPhoneAlarm } from "@/src/phoneAlarm";
import { scrub } from "@/src/scrub";
import { fonts, getThemePreference, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { VERSION } from "@/src/version";
import { noteQuiet } from "@/src/quiet";

export const SUPPORT_MAIL = "OptiGoassist@gmail.com"; // V10 : le contact, sans numéro de téléphone

const pad = (n: number) => String(n).padStart(2, "0");
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const ago = (ms: number | null) => {
  if (!ms) return "jamais";
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? "à l’instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
};
const DAY = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];

/** Efface ce qui ressemble à un secret : adresses e-mail, clés et jetons, liens avec paramètres, le code de l'objet.
 * V10 : déplacé dans src/scrub.ts (aussi utilisé par les rapports de plantage). */
export { scrub };

// Le journal de l'appli : ce qu'il faut pour comprendre un souci, rien de personnel
async function appJournal(dev: Device | null, view: DashboardView | null | undefined, st: ServerStatus | undefined, stErr: boolean): Promise<string[]> {
  const version = VERSION;
  const built = (Constants.expoConfig?.extra as { buildDate?: string } | undefined)?.buildDate ?? "";
  const prefs = await loadNotifPrefs();
  const allowed = await notificationsAllowed();
  const preset = notifPreset(prefs);
  const vd = view?.device;
  const a11y = getA11y();
  const labo = LABO_FEATURES.filter((f) => laboOn(f.id)).map((f) => f.id);
  return [
    `Appli ${version}${built ? ` (${built.slice(0, 10)})` : ""} · ${Platform.OS} ${String(Platform.Version ?? "")} · langue ${getLang()} · thème ${getThemePreference()}`,
    `Serveur : ${stErr ? "injoignable" : st ? (st.live ? "temps réel" : `démo${st.reason ? ` (${st.reason})` : ""}`) : "?"}`,
    dev
      ? `Objet : programme n° ${dev.firmware_version ?? "?"}${dev.firmware_latest != null ? ` (dernier n° ${dev.firmware_latest})` : ""} · ${vd?.paired ? (vd.online === false ? "hors ligne" : "en ligne") : "pas relié"} · vu ${ago(vd?.last_seen ? Date.parse(vd.last_seen) : null)}${vd?.battery_level != null ? ` · batterie ${vd.battery_level} %` : ""}${vd?.wifi_ok === false ? " · Wi‑Fi coupé" : ""}`
      : "Objet : aucun",
    `Notifications : ${allowed ? "autorisées" : "coupées"} · ${preset ?? "sur mesure"}${prefs.quiet ? ` · silence ${prefs.quiet_from}–${prefs.quiet_to}` : ""}`,
    `Accessibilité : ${[a11y.bigText && "gros texte", a11y.contrast && "contraste", a11y.reduceMotion && "animations réduites", !a11y.haptics && "sans vibrations"].filter(Boolean).join(", ") || "rien"}`,
    `Labo : ${labo.length ? labo.join(", ") : "rien"}`,
  ];
}

// Le diagnostic du réveil : les réveils de l'objet et le réveil suivi du téléphone, chaque étape avec son heure
async function alarmDiagnostic(dev: Device | null): Promise<string[]> {
  const alarms = dev?.alarms?.length ? dev.alarms : dev?.alarm ? [dev.alarm] : [];
  const lines = alarms.map((a) => `Réveil ${a.time} ${a.enabled ? "allumé" : "éteint"} · ${a.days.length === 7 ? "tous les jours" : a.days.map((d) => DAY[d] ?? d).join(" ")}${a.id === "telephone" ? " · suit le téléphone" : ""}`);
  const follow = await followingPhone().catch(() => false);
  const out = [...(lines.length ? lines : ["Aucun réveil sur l’objet"]), `Suivre le réveil du téléphone : ${follow || dev?.follow_phone_alarm ? "oui" : "non"}`];
  if (follow || dev?.follow_phone_alarm) {
    const info = await readPhoneAlarm().catch(() => null);
    const rules = await alarmRules().catch(() => null);
    if (info) out.push(`Prochain réveil du téléphone : ${info.at ? hm(info.at) : "aucun"}${info.app ? ` (${info.app})` : ""} · ${info.kept ? "retenu" : `écarté (${info.reason})`}`);
    if (rules) out.push(`Heures suivies : ${rules.from} h – ${rules.to} h${rules.ignore.length ? ` · ${rules.ignore.length} appli(s) écartée(s)` : ""}`);
    out.push(`Dernier envoi au serveur : ${ago(lastPhoneSync(dev))}`);
  }
  return out;
}

export function ReportSheet({ visible, onClose, from, journal: journalDefault = true, diagnostic: diagDefault = false }: {
  visible: boolean;
  onClose: () => void;
  from?: string; // d'où l'on signale : « Labo », « Aide »…
  journal?: boolean;
  diagnostic?: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const m = useMetro();
  const { data: st, isError: stErr } = useServerStatus();
  const [msg, setMsg] = useState("");
  const [withJournal, setWithJournal] = useState(journalDefault);
  const [withDiag, setWithDiag] = useState(diagDefault);
  const [withShot, setWithShot] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [parts, setParts] = useState<{ journal: string[]; diag: string[] }>({ journal: [], diag: [] });

  // à l'ouverture : la capture de la page d'où l'on vient (gardée seulement si on la joint), et les informations à joindre
  useEffect(() => {
    if (!visible) return;
    setWithJournal(journalDefault);
    setWithDiag(diagDefault);
    setWithShot(false);
    setPreview(false);
    let alive = true;
    if (Platform.OS !== "web") captureScreen({ format: "jpg", quality: 0.7, result: "tmpfile" }).then((u) => alive && setShot(u ?? null)).catch(() => alive && setShot(null));
    Promise.all([appJournal(m.device ?? null, m.v, st, stErr), alarmDiagnostic(m.device ?? null)])
      .then(([journal, diag]) => alive && setParts({ journal, diag }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const code = m.device?.device_id ?? null;
  const text = [
    `OptiGo · signalement${from ? ` depuis ${from}` : ""}`,
    "",
    msg.trim() || "(pas de message)",
    ...(withJournal ? ["", "— Journal de l’appli", ...parts.journal.map((x) => scrub(x, code))] : []),
    ...(withDiag ? ["", "— Diagnostic du réveil", ...parts.diag.map((x) => scrub(x, code))] : []),
    ...(withShot && shot ? ["", "— Une capture d’écran suit."] : []),
  ].join("\n");

  const send = async () => {
    try {
      await Share.share({ message: text, title: t("Signaler un souci") });
      if (withShot && shot && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(shot, { mimeType: "image/jpeg", dialogTitle: t("La capture d’écran") });
    } catch (err) { noteQuiet("ReportSheet:send", err); }
    setMsg("");
    onClose();
  };
  const mail = () => {
    const body = text.length > 1800 ? `${text.slice(0, 1800)}…` : text;
    Linking.openURL(`mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(`OptiGo ${VERSION} · ${t("Signaler un souci")}`)}&body=${encodeURIComponent(body)}`).catch(() => undefined);
    onClose();
  };

  return (
    <Sheet visible={visible} title="Signaler un souci" onClose={onClose} testID="report-sheet">
      <TextInput
        testID="report-message"
        value={msg}
        onChangeText={setMsg}
        multiline
        placeholder="Que s’est-il passé ? Par exemple : le réveil de 7:00 n’est pas arrivé sur l’objet ce matin."
        placeholderTextColor={colors.muted}
        style={[s.input, { backgroundColor: colors.surfaceSecondary, color: colors.onSurface }]}
        textAlignVertical="top"
      />

      <Group title="Joindre">
        <ToggleRow icon="scroll-text" tint={TINT.gray} label="Le journal de l’appli" value={withJournal} onChange={setWithJournal} testID="report-journal" />
        <ToggleRow icon="alarm-clock" tint={TINT.red} label="Le diagnostic du réveil" value={withDiag} onChange={setWithDiag} testID="report-diagnostic" />
        {Platform.OS !== "web" ? <ToggleRow icon="smartphone" tint={TINT.blue} label="Une capture d’écran" value={withShot} onChange={setWithShot} testID="report-shot" /> : null}
      </Group>
      <Text style={s.note}>{t("Aucun mot de passe, code ni adresse n’est joint. Vous voyez tout avant l’envoi.")}</Text>

      <Pressable testID="report-preview" onPress={() => setPreview(!preview)} style={s.previewBtn} hitSlop={6}>
        <Text style={[s.previewBtnText, { color: colors.brandPrimary }]}>{preview ? "Cacher" : "Voir ce qui sera envoyé"}</Text>
        <Lucide name={preview ? "chevron-up" : "chevron-down"} size={16} color={colors.brandPrimary} />
      </Pressable>
      {preview ? (
        <View style={[s.preview, { backgroundColor: colors.surfaceSecondary }]} testID="report-preview-text">
          {/* le texte exact, tel qu'il partira (en français, sans traduction) */}
          <RNText style={s.previewText} selectable>
            {text}
          </RNText>
          {withShot && shot ? <Image source={{ uri: shot }} style={s.shot} contentFit="contain" /> : null}
        </View>
      ) : null}

      <View style={{ marginTop: 16, gap: 4 }}>
        <PrimaryButton testID="report-send" label="Envoyer" onPress={send} />
        <Pressable testID="report-mail" onPress={mail} style={s.mailBtn}>
          <Text style={[s.mailText, { color: colors.brandPrimary }]}>{t("Par e-mail, à l’équipe")}</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  input: { minHeight: 110, borderRadius: radii.tile, padding: 14, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22 },
  note: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  previewBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 12 },
  previewBtnText: { fontFamily: fonts.medium, fontSize: fs.body },
  preview: { borderRadius: radii.tile, padding: 14, gap: 10 },
  previewText: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontSize: fs.small, lineHeight: 18, color: c.onSurface },
  shot: { width: 120, height: 240, borderRadius: radii.chip, alignSelf: "center" },
  mailBtn: { alignItems: "center", paddingVertical: 12 },
  mailText: { fontFamily: fonts.medium, fontSize: fs.body },
}));
