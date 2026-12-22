// Réglages du téléphone › Notifications (V11, D15 : autrefois « Alertes ». V10 : les notifications, et le réveil du téléphone suivi par l'objet ; 10.0, refaite) : trois préréglages en haut (Calme, Normal, Tout) qui règlent
// l'ensemble, puis chaque notification rangée par moment — Avant de partir, Pendant le trajet, Mes lignes, Réveil et
// objet, Silence — avec une phrase qui dit ce qui arrivera, et « Tester une notification ». Tout est calculé et
// programmé sur ce téléphone (src/notify.ts). Les rappels de l'agenda et des anniversaires se règlent ICI seulement
// (les pages Agenda et Anniversaires de l'écran montrent un lien « Régler dans… »).
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { morningWindow } from "@/src/background";
import { scheduleBirthdays } from "@/src/birthdays";
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Segmented } from "@/src/components/ui";
import { followAvailable } from "@/src/phoneAlarm";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useLabo } from "@/src/labo";
import { t } from "@/src/i18n";
import { askNotifications, DEFAULT_NOTIF, NOTIF_PRESET_LABEL, NOTIF_PRESETS, NotifPrefs, NotifPreset, notificationsAllowed, notifPreset, notifyNow } from "@/src/notify";
import { isWeb } from "@/src/web";
import { pushSupport } from "@/src/webPush";
import { openIosGuide } from "@/src/components/IosGuide";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda, useNotifPrefs } from "@/src/usePhone";

const hhmm = (m: number) => `${Math.floor(((m % 1440) + 1440) % 1440 / 60)}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
const PRESET_TEXT: Record<NotifPreset | "custom", string> = {
  calme: "Calme : les grèves et travaux de demain, rien la nuit.",
  normal: "Normal : vos départs, le trafic de vos lignes.",
  tout: "Tout : tout ce que l’appli sait dire, même le soir et le week-end.",
  custom: "Sur mesure : vos propres choix, ci-dessous.",
};

function WebNotifications({ allowed, leave, last, onAllow, change }: { allowed: boolean; leave: boolean; last: boolean; onAllow: () => Promise<void>; change: (patch: Partial<NotifPrefs>, ask?: boolean) => void }) {
  const s = useStyles();
  const [sent, setSent] = useState(false);
  const can = pushSupport();
  const test = async () => {
    await notifyNow(t("OptiGo · essai"), t("Voici à quoi ressemble une alerte."), "traffic", undefined, { always: true });
    setSent(true);
    setTimeout(() => setSent(false), 6000);
  };
  return (
    <SubPage title="Notifications" testID="settings-notifications">
      {can === "install" ? (
        <Group footer="L’iPhone n’accepte les alertes que d’une appli gardée sur l’écran d’accueil.">
          <Row testID="notif-install" icon="square-plus" tint={TINT.blue} label="Garder OptiGo sur l’écran d’accueil" onPress={() => openIosGuide("alerts")} />
        </Group>
      ) : can === "no" ? (
        <Text style={s.presetNote} testID="notif-none">{t("Ce navigateur ne reçoit pas d’alertes.")}</Text>
      ) : (
        <>
          <Group footer={allowed ? undefined : "Si rien ne s’ouvre, autorisez les notifications d’OptiGo dans les réglages de l’appareil."}>
            <Row testID={allowed ? "notif-allowed" : "notif-allow"} icon="bell" tint={TINT.red} label="Sur cet appareil" value={t(allowed ? "Autorisées" : "Autoriser")} chevron={!allowed} onPress={allowed ? undefined : onAllow} />
            {allowed ? <Row testID="notif-test" icon="send" tint={TINT.gray} label={sent ? "Envoyée" : "Tester une notification"} chevron={false} onPress={test} /> : null}
          </Group>
          <Group title="Mes départs">
            <ToggleRow testID="notif-leave" icon="bell" tint={TINT.orange} label="Me prévenir de partir" value={leave} onChange={(x) => change({ leave: x }, x)} />
            <ToggleRow testID="notif-last-metro" icon="moon-star" tint={TINT.indigo} label="Dernier métro" value={last} onChange={(x) => change({ last_metro: x }, x)} />
          </Group>
        </>
      )}
    </SubPage>
  );
}

export default function NotificationSettings() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const m = useMetro();
  const { prefs, set } = useNotifPrefs();
  const agenda = useAgenda();
  const [allowed, setAllowed] = useState(true);
  const [sent, setSent] = useState(false);
  const [quietOpen, setQuietOpen] = useState(false);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [trafficOpen, setTrafficOpen] = useState(false);
  const [learn, setLearn] = useState(false);
  const router = useRouter();
  const [labo] = useLabo();
  const green = scheme === "dark" ? ink.greenNight : ink.greenText;
  useEffect(() => {
    notificationsAllowed().then(setAllowed);
  }, []);
  const turnOn = async () => setAllowed(await askNotifications());

  const p: NotifPrefs = { ...DEFAULT_NOTIF, ...(prefs ?? {}) };
  const preset = prefs ? notifPreset(prefs) : "normal";
  const [a, b] = morningWindow(m.device ?? null);
  const linked = !!agenda.data?.linked;
  const from = p.quiet_from ?? "22:00";
  const to = p.quiet_to ?? "07:00";

  // après un changement : on reprogramme ce qui l'est d'avance (agenda, anniversaires) avec les nouveaux réglages
  const reschedule = () => {
    if (linked) agenda.resync(false).catch(() => undefined);
    scheduleBirthdays(m.device?.birthdays ?? []).catch(() => undefined);
  };
  const change = async (patch: Partial<NotifPrefs>, ask = false) => {
    await set(patch);
    if (ask) turnOn();
    reschedule();
  };
  const applyPreset = async (k: NotifPreset) => {
    await set({ ...NOTIF_PRESETS[k] });
    turnOn();
    reschedule();
  };

  const laboOn = !!labo.live_trip;
  // V14 (SITE-04) : dans un navigateur, seulement ce qui y marche (rien en arrière-plan, pas de trajet en direct)
  if (isWeb) return <WebNotifications allowed={allowed} leave={p.leave !== false} last={!!p.last_metro} onAllow={turnOn} change={change} />;
  return (
    <SubPage title="Notifications" testID="settings-notifications">
      {/* V11 (D15 · D16 · S08, maquette « notifs-v11 ») : l'autorisation du téléphone en tête */}
      <Group>
        <Row
          testID={allowed ? "notif-allowed" : "notif-allow"}
          icon="bell"
          tint={TINT.red}
          label="Sur ce téléphone"
          chevron={!allowed}
          right={
            allowed ? (
              <View style={s.allowed}>
                <Lucide name="check" size={17} color={green} />
                <Text style={[s.allowedText, { color: green }]}>{t("Autorisées")}</Text>
              </View>
            ) : undefined
          }
          value={allowed ? undefined : t("Autoriser")}
          onPress={
            allowed
              ? undefined
              : async () => {
                  await turnOn();
                  if (!(await notificationsAllowed())) Linking.openSettings();
                }
          }
        />
      </Group>

      {/* Combien : un toucher règle tout ; un réglage changé à la main donne « Sur mesure » */}
      <Text style={s.head}>{t("Combien")}</Text>
      {/* V14 (point 9, maquette gardée) : la même pilule ronde que « Message · Dessin · Photo », avec la pastille qui glisse */}
      <Segmented
        testID="notif-presets"
        options={(Object.keys(NOTIF_PRESETS) as NotifPreset[]).map((k) => ({ value: k, label: NOTIF_PRESET_LABEL[k] }))}
        value={(preset ?? "custom") as NotifPreset}
        onChange={(k) => applyPreset(k)}
      />
      <Text style={s.presetNote} testID="notif-preset-text">
        {t(PRESET_TEXT[preset ?? "custom"])}
      </Text>
      {/* « En savoir plus » : les phrases qui disaient ce qui arrivera ; « Tester » : voir une vraie notification arriver */}
      <View style={[s.links, { paddingTop: 6 }]}>
        <Pressable testID="notif-learn" onPress={() => setLearn(true)} hitSlop={6}>
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("En savoir plus")}</Text>
        </Pressable>
        <Text style={s.linkDot}> · </Text>
        <Pressable
          testID="notif-test"
          hitSlop={6}
          onPress={async () => {
            await turnOn();
            await notifyNow(t("OptiGo · essai"), t("Voici à quoi ressemble une notification. Tout fonctionne sur ce téléphone."), "traffic", undefined, { always: true });
            setSent(true);
            setTimeout(() => setSent(false), 4000);
          }}
        >
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t(sent ? "Envoyée : regardez en haut de l’écran" : "Tester une notification")}</Text>
        </Pressable>
      </View>

      <Group title="Mes départs">
        <ToggleRow testID="notif-leave" icon="bell" tint={TINT.orange} label="Me prévenir de partir" value={p.leave !== false} onChange={(x) => change({ leave: x }, x)} />
        {/* V14 (point 9) : un rendez-vous de l'agenda qui a une adresse dit quand partir et avec quelle ligne (src/rdvLeave.ts) */}
        <ToggleRow testID="notif-rdv" icon="calendar-days" tint={TINT.pink} label="Partir pour mes rendez-vous" value={p.rdv_leave !== false} onChange={(x) => change({ rdv_leave: x }, x)} />
        <ToggleRow testID="notif-last-metro" icon="moon-star" tint={TINT.indigo} label="Dernier métro" value={!!p.last_metro} onChange={(x) => change({ last_metro: x }, x)} />
        <Row testID="elsewhere-live-trip" icon="navigation" tint={TINT.blue} label="Trajet en direct" value={t(laboOn ? "Activé" : "Non")} onPress={() => router.push("/reglages/labo" as any)} />
      </Group>

      <Group title="Mes lignes">
        <Row testID="notif-traffic" icon="triangle-alert" tint={TINT.red} label="Trafic du matin" value={p.traffic ? `${hhmm(a)} – ${hhmm(b)}` : t("Non")} onPress={() => setTrafficOpen(true)} />
        <ToggleRow testID="notif-traffic-eve" icon="calendar" tint={TINT.orange} label="Grèves et travaux" value={p.traffic_eve !== false} onChange={(x) => change({ traffic_eve: x }, x)} />
      </Group>

      <Group title="Le reste">
        <Row testID="notif-quiet" icon="moon" tint={TINT.indigo} label="Heures de silence" value={p.quiet ? `${from} – ${to}` : t("Non")} onPress={() => setQuietOpen(true)} />
        {followAvailable() ? <Row testID="row-phone-alarm" icon="alarm-clock" tint={TINT.orange} label="Réveil du téléphone" onPress={() => router.push("/reglages/reveil-telephone" as any)} /> : null}
      </Group>


      <Sheet visible={trafficOpen} title={t("Trafic du matin")} onClose={() => setTrafficOpen(false)} testID="notif-traffic-sheet">
        <Group>
          <ToggleRow testID="notif-traffic-on" icon="triangle-alert" tint={TINT.red} label="Alerte trafic du matin" value={!!p.traffic} onChange={(x) => change({ traffic: x }, x)} />
          {p.traffic ? <ToggleRow testID="notif-traffic-weekend" icon="calendar-range" tint={TINT.purple} label="Aussi le week-end" value={!!p.traffic_weekend} onChange={(x) => change({ traffic_weekend: x })} /> : null}
        </Group>
        <Text style={s.presetNote}>{t(`Si une de vos lignes est perturbée entre ${hhmm(a)} et ${hhmm(b)}, vous êtes prévenu. Android choisit le moment exact.`)}</Text>
      </Sheet>

      <Sheet visible={quietOpen} title={t("Heures de silence")} onClose={() => setQuietOpen(false)} testID="notif-quiet-sheet">
        <Group>
          <ToggleRow testID="notif-quiet-on" icon="moon" tint={TINT.indigo} label="Heures de silence" value={!!p.quiet} onChange={(x) => change({ quiet: x })} />
          {p.quiet ? <Row testID="notif-quiet-hours" icon="clock" tint={TINT.gray} label="De – à" value={`${from} – ${to}`} onPress={() => setHoursOpen(true)} /> : null}
        </Group>
        <Text style={s.presetNote}>{t("Pendant ces heures, rien d’automatique ne sonne : une alerte attend la fin du silence. Ce que vous demandez vous-même passe toujours.")}</Text>
      </Sheet>
      <QuietHoursSheet
        visible={hoursOpen}
        start={from}
        end={to}
        title="Heures de silence"
        description="Pendant ces heures, rien d’automatique ne sonne. Une alerte attend la fin du silence."
        onClose={() => setHoursOpen(false)}
        onSave={(x, y) => {
          setHoursOpen(false);
          change({ quiet_from: x, quiet_to: y });
        }}
      />

      <Sheet visible={learn} title={t("Notifications")} onClose={() => setLearn(false)} testID="notif-learn-sheet">
        <View style={{ gap: 14, paddingBottom: 8 }}>
          {[
            ["Me prévenir de partir", "Touchez « Me prévenir » sur l’accueil ou dans un itinéraire : le téléphone sonne à l’heure de partir."],
            ["Dernier métro", "Le soir, si vous n’êtes pas chez vous, un rappel 30 min avant le dernier métro."],
            ["Trafic du matin", "Si une de vos lignes est perturbée le matin, vous êtes prévenu."],
            ["Grèves et travaux", "La veille vers 19 h, ceux de demain sur vos lignes (le vendredi : tout le week-end)."],
            ["Partir pour mes rendez-vous", "Un rendez-vous de l’agenda qui a une adresse : 15 min avant de partir, puis au moment de partir, avec la ligne à prendre et l’heure d’arrivée (agenda relié dans Mon écran › Agenda)."],
          ].map(([h, x]) => (
            <View key={h} style={{ gap: 3 }}>
              <Text style={s.learnTitle}>{t(h)}</Text>
              <Text style={s.learnText}>{t(x)}</Text>
            </View>
          ))}
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  allowed: { flexDirection: "row", alignItems: "center", gap: 6 },
  allowedText: { fontFamily: fonts.regular, fontSize: fs.body },
  links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", paddingHorizontal: 16, paddingTop: 10 },
  link: { fontFamily: fonts.regular, fontSize: fs.text },
  linkDot: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  learnTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  learnText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted },
  presets: { marginTop: 0, borderRadius: radii.tile, padding: 3, flexDirection: "row" },
  preset: { flex: 1, height: 36, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  presetText: { fontFamily: fonts.medium, fontSize: fs.body },
  presetNote: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  phrase: { paddingLeft: 57, paddingRight: 16, paddingBottom: 12, marginTop: -6, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  test: { marginTop: 24, height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  testText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
