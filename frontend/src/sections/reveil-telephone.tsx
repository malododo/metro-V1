// Réglages du téléphone › Suivre le réveil du téléphone (10.0 : déplacé ici depuis la page Réveils, qui ne garde
// qu'un lien — un réglage n'existe que d'un côté). L'Horloge du téléphone reliée comme l'agenda : l'objet suit chaque
// changement, même appli fermée (récepteur Android + vérification de fond toutes les 15 min). Les réveils créés dans
// OptiGo restent allumés (keep_others). On voit d'où vient le réveil lu (quelle appli), celui qu'on écarte et
// pourquoi (heure du coucher…), les heures de réveil suivies, et ce qui peut bloquer (démarrage automatique, batterie).
// Le détail de chaque étape est dans « Diagnostic du réveil » (Réglages de l'écran › Réveils).
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { AppState, Platform, Pressable, View } from "react-native";

import { askBatteryUnrestricted, batteryUnrestricted, openAutostart, PhoneAlarmInfo, phoneMaker } from "@/modules/app-icon";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { ElsewhereRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { ALARM_HOURS, alarmRules, AlarmRules, followAvailable, followingPhone, lastPhoneSync, readPhoneAlarm, saveAlarmRules, setFollowingPhone, syncPhoneAlarm } from "@/src/phoneAlarm";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { STRICT_MAKERS } from "@/src/useAlarmHealth";
import { useMetro } from "@/src/useMetro";

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const pad = (n: number) => String(n).padStart(2, "0");

// « demain », « mercredi »… pour le prochain réveil du téléphone
function whenLabel(at: number) {
  const d = new Date(at);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 86400000);
  return n <= 0 ? t("aujourd’hui") : n === 1 ? t("demain") : t(WEEKDAYS[d.getDay()]);
}
function agoLabel(ms: number | null) {
  if (!ms) return t("Pas encore synchronisé");
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t("Synchronisé à l’instant");
  if (m < 60) return `${t("Synchronisé il y a")} ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `${t("Synchronisé il y a")} ${h} h` : t("Synchronisé il y a plus d’un jour");
}

export default function PhoneAlarmSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [follow, setFollow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<PhoneAlarmInfo | null>(null);
  const [rules, setRules] = useState<AlarmRules | null>(null);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [freeBattery, setFreeBattery] = useState(true); // 9.0 : l'économie de batterie d'Android
  const reread = () => readPhoneAlarm().then(setInfo).catch(() => undefined);
  const phoneNext = info?.kept ? info.at : null;
  useEffect(() => {
    followingPhone().then(setFollow);
    alarmRules().then(setRules);
    reread();
    setFreeBattery(batteryUnrestricted());
    // 8.0 : en ouvrant la page, et en revenant de l'appli Horloge, l'objet est recalé tout de suite
    syncPhoneAlarm(m.device ?? null).catch(() => false);
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        reread();
        setFreeBattery(batteryUnrestricted());
        syncPhoneAlarm(m.device ?? null).catch(() => false);
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const strict = STRICT_MAKERS.test(phoneMaker());
  const linked = follow || !!m.device?.follow_phone_alarm;

  const link = async (on: boolean) => {
    setBusy(true);
    setFollow(on);
    const ok = await setFollowingPhone(on);
    setBusy(false);
    if (!ok) iosAlert(t("Pas de réponse du serveur"), t("Le lien sera fait dès que le serveur répond (il peut mettre une minute à se réveiller)."));
    // 9.0 : sans ça, la nuit, Android coupe le réseau des applis fermées et le changement n'arrive pas
    else if (on && Platform.OS === "android" && !batteryUnrestricted())
      iosAlert(t("Une dernière chose"), t("Pour que l’objet suive l’Horloge même la nuit, appli fermée, laissez OptiGo sans restriction de batterie."), [
        { text: t("Plus tard"), style: "cancel" },
        { text: t("Autoriser"), onPress: () => void askBatteryUnrestricted() },
      ]);
  };

  // iPhone : iOS ne laisse pas lire les réveils de l'Horloge
  if (!followAvailable())
    return (
      <SubPage title="Réveil du téléphone" testID="settings-phone-alarm">
        <Group footer="Sur iPhone, les réveils de l’Horloge ne peuvent pas être lus : créez vos réveils dans OptiGo (Réglages de l’écran › Réveils).">
          <Row testID="phone-alarm-unavailable" icon="alarm-clock" tint={TINT.orange} label="Suivre le réveil du téléphone" value="Indisponible" />
        </Group>
      </SubPage>
    );

  return (
    <SubPage title="Réveil du téléphone" testID="settings-phone-alarm">
      {!linked ? (
        <View style={[s.hero, { backgroundColor: g.card }]} testID="alarm-phone-hero">
          <View style={s.heroIcon}>
            <Lucide name="alarm-clock" size={30} color={ink.white} />
          </View>
          <Text style={s.heroTitle}>{t("Le réveil du téléphone, sur l’objet")}</Text>
          <Text style={s.heroText}>{t("Reliez l’appli Horloge de ce téléphone : l’objet sonne en même temps, et suit tout seul vos changements.")}</Text>
          <View style={s.features}>
            <Feature icon="refresh-cw" title={t("Toujours à jour")} text={t("Vous changez l’heure dans l’Horloge : l’objet suit, même appli fermée")} />
            <Feature icon="alarm-clock" title={t("Vos réveils restent allumés")} text={t("Ceux créés dans OptiGo sonnent aussi")} />
            <Feature icon="wifi-off" title={t("Sonne même sans Wi‑Fi")} text={t("Le réveil est gardé dans l’objet")} />
          </View>
          <PrimaryButton testID="alarm-link" label={t("Relier l’Horloge du téléphone")} loading={busy} onPress={() => link(true)} />
          <Text style={s.heroNote}>
            {phoneNext ? `${t("Prochain réveil du téléphone")} : ${whenLabel(phoneNext)} ${new Date(phoneNext).getHours()}:${pad(new Date(phoneNext).getMinutes())}` : t("Aucun réveil réglé sur le téléphone pour l’instant.")}
          </Text>
        </View>
      ) : (
        <>
          <View style={[s.linked, { backgroundColor: g.card }]} testID="alarm-phone-linked">
            <View style={[s.smallIcon, { backgroundColor: TINT.orange }]}>
              <Lucide name="alarm-clock" size={20} color={ink.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.linkedLabel}>{t("Horloge du téléphone")}</Text>
              {phoneNext ? (
                <Text style={s.linkedTime}>
                  {new Date(phoneNext).getHours()}:{pad(new Date(phoneNext).getMinutes())}
                  <Text style={s.linkedWhen}> · {whenLabel(phoneNext)}</Text>
                </Text>
              ) : (
                <Text style={s.linkedWhen}>{t("Aucun réveil réglé")}</Text>
              )}
              {info?.kept && info.app ? <Text style={s.linkedWhen}>{t("posé par")} {info.app}</Text> : null}
              <View style={s.syncRow}>
                <Lucide name="circle-check" size={13} color={colors.success} />
                <Text style={s.syncText}>{agoLabel(lastPhoneSync(m.device))}</Text>
              </View>
            </View>
          </View>
          {info && !info.kept && info.at ? (
            <View style={[s.skipped, { backgroundColor: g.card }]} testID="alarm-phone-skipped">
              <Lucide name="moon" size={18} color={colors.muted} />
              <Text style={s.skippedText}>
                {info.reason === "hours"
                  ? t(`${new Date(info.at).getHours()}:${pad(new Date(info.at).getMinutes())} n’est pas une heure de réveil : l’objet ne sonne pas (souvent le rappel « heure du coucher »). Le vrai réveil est lu juste après.`)
                  : info.reason === "ignored"
                    ? t(`${new Date(info.at).getHours()}:${pad(new Date(info.at).getMinutes())} vient d’une appli écartée : l’objet ne sonne pas.`)
                    : info.reason === "not_clock"
                      ? t(`${new Date(info.at).getHours()}:${pad(new Date(info.at).getMinutes())} vient de ${info.app || "une autre appli"}, qui n’est pas un réveil : l’objet ne sonne pas. Le vrai réveil est lu juste après.`)
                      : t("Ce réveil vient de OptiGo lui-même : il n’est pas recopié.")}
              </Text>
              {/* V11 : une appli de réveil peu connue peut être écartée à tort : on la suit d'un toucher */}
              {info.reason === "not_clock" && info.pkg && rules ? (
                <Pressable
                  testID="alarm-follow-app"
                  hitSlop={8}
                  onPress={async () => {
                    const r = { ...rules, ignore: [...rules.ignore.filter((x) => x !== `+${info.pkg}`), `+${info.pkg}`] };
                    setRules(r);
                    await saveAlarmRules(r);
                    reread();
                  }}
                >
                  <Text style={[s.skippedText, { color: colors.brandPrimary, fontWeight: "600" }]}>{t("La suivre quand même")}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <Group footer={strict ? "Android ne partage que le prochain réveil de l’appli Horloge : l’objet garde un réveil « Téléphone » calé dessus. Ce téléphone bloque les applis fermées : autorisez le « Démarrage automatique » de OptiGo, sinon l’objet ne suit qu’à l’ouverture de l’appli." : "Android ne partage que le prochain réveil de l’appli Horloge : l’objet garde un réveil « Téléphone » calé dessus, même appli fermée."}>
            <Row
              testID="alarm-phone-sync"
              icon="refresh-cw"
              tint={TINT.blue}
              label="Synchroniser maintenant"
              chevron={false}
              onPress={async () => {
                setBusy(true);
                const ok = await syncPhoneAlarm(m.device ?? null, true).catch(() => false);
                setBusy(false);
                reread();
                if (!ok) iosAlert(t("Pas de réponse du serveur"), t("Le lien sera fait dès que le serveur répond (il peut mettre une minute à se réveiller)."));
              }}
              value={busy ? "…" : undefined}
            />
            <Row
              testID="alarm-hours"
              icon="sunrise"
              tint={TINT.orange}
              label="Heures suivies"
              value={rules ? t((ALARM_HOURS.find((h) => h.from === rules.from && h.to === rules.to) ?? ALARM_HOURS[0]).label) : undefined}
              onPress={() => setHoursOpen(true)}
            />
            {info?.pkg && info.reason !== "self" && !/clock|alarm|horloge|deskclock/i.test(info.pkg) && rules ? (
              <Row
                testID="alarm-ignore-app"
                icon="ban"
                tint={TINT.gray}
                label={rules.ignore.includes(info.pkg) ? `${t("Suivre de nouveau")} ${info.app}` : `${t("Écarter les réveils de")} ${info.app}`}
                chevron={false}
                onPress={async () => {
                  const ignore = rules.ignore.includes(info.pkg) ? rules.ignore.filter((x) => x !== info.pkg) : [...rules.ignore, info.pkg];
                  const r = { ...rules, ignore };
                  setRules(r);
                  await saveAlarmRules(r);
                  reread();
                  syncPhoneAlarm(m.device ?? null, true).catch(() => false);
                }}
              />
            ) : null}
            {strict ? (
              <Row testID="alarm-autostart" icon="rocket" tint={TINT.orange} label="Démarrage automatique" sub="Pour suivre l’Horloge même appli fermée" onPress={() => openAutostart()} />
            ) : null}
            <Row
              testID="alarm-battery"
              icon={freeBattery ? "battery-full" : "battery-warning"}
              tint={freeBattery ? TINT.green : TINT.orange}
              label="Batterie"
              sub={freeBattery ? undefined : "Sans restriction, l’objet suit aussi la nuit"}
              value={freeBattery ? "Sans restriction" : "À autoriser"}
              onPress={() => askBatteryUnrestricted()}
            />
          </Group>
          <Group>
            <ElsewhereRow testID="elsewhere-alarm-diagnostic" icon="stethoscope" tint={TINT.green} label="Diagnostic du réveil" side="ecran" place="Réveils" to="/reglages/reveil-diagnostic" />
          </Group>
          <Group>
            <Row
              testID="alarm-unlink"
              label="Ne plus suivre le téléphone"
              danger
              chevron={false}
              onPress={() =>
                iosAlert(t("Ne plus suivre le téléphone ?"), t("Le réveil « Téléphone » est retiré de l’objet. Vos autres réveils restent."), [
                  { text: t("Annuler"), style: "cancel" },
                  { text: t("Ne plus suivre"), style: "destructive", onPress: () => link(false) },
                ])
              }
            />
          </Group>
        </>
      )}
      <OptionSheet
        testID="alarm-hours-sheet"
        visible={hoursOpen}
        title={t("Heures de réveil suivies")}
        options={ALARM_HOURS.map((h) => ({ value: h.id, label: `${t(h.label)} · ${t(h.sub)}` }))}
        value={(rules && ALARM_HOURS.find((h) => h.from === rules.from && h.to === rules.to)?.id) || "morning"}
        onClose={() => setHoursOpen(false)}
        onSelect={async (id) => {
          setHoursOpen(false);
          const h = ALARM_HOURS.find((x) => x.id === id)!;
          const r = { from: h.from, to: h.to, ignore: rules?.ignore ?? [] };
          setRules(r);
          await saveAlarmRules(r);
          reread();
          syncPhoneAlarm(m.device ?? null, true).catch(() => false);
        }}
      />
    </SubPage>
  );
}

function Feature({ icon, title, text }: { icon: string; title: string; text: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.feature}>
      <Lucide name={icon as any} size={22} color={colors.brandPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={s.featureTitle}>{title}</Text>
        <Text style={s.featureText}>{text}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: radii.card, padding: 20, gap: 14, alignItems: "stretch" },
  skipped: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: radii.card, padding: 14, marginTop: 10 },
  skippedText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 19, color: c.muted },
  heroIcon: { alignSelf: "center", width: 64, height: 64, borderRadius: radii.tile, backgroundColor: TINT.orange, alignItems: "center", justifyContent: "center", marginTop: 4 },
  heroTitle: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.5, color: c.onSurface, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, textAlign: "center" },
  heroNote: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted, textAlign: "center" },
  features: { gap: 14, paddingVertical: 6 },
  feature: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  featureTitle: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  featureText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  linked: { marginTop: 20, borderRadius: radii.card, padding: 16, flexDirection: "row", gap: 14, alignItems: "center" },
  smallIcon: { width: 44, height: 44, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  linkedLabel: { fontFamily: fonts.medium, fontSize: fs.text, color: c.muted },
  linkedTime: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.5, color: c.onSurface, fontVariant: ["tabular-nums"] },
  linkedWhen: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, letterSpacing: 0 },
  syncRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  syncText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
}));
