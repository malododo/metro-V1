// Réglages du téléphone › Alertes (V10 : les notifications, et le réveil du téléphone suivi par l'objet ; 10.0, refaite) : trois préréglages en haut (Calme, Normal, Tout) qui règlent
// l'ensemble, puis chaque notification rangée par moment — Avant de partir, Pendant le trajet, Mes lignes, Réveil et
// objet, Silence — avec une phrase qui dit ce qui arrivera, et « Tester une notification ». Tout est calculé et
// programmé sur ce téléphone (src/notify.ts). Les rappels de l'agenda et des anniversaires se règlent ICI seulement
// (les pages Agenda et Anniversaires de l'écran montrent un lien « Régler dans… »).
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { morningWindow } from "@/src/background";
import { scheduleBirthdays } from "@/src/birthdays";
import { Group, MenuRow, Row, Section, SubPage, TINT } from "@/src/components/IosList";
import { followAvailable } from "@/src/phoneAlarm";
import PhoneAlarmPart from "@/src/sections/reveil-telephone";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { ElsewhereRow, SwitchRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { askNotifications, DEFAULT_NOTIF, NOTIF_PRESET_LABEL, NOTIF_PRESETS, NotifPrefs, NotifPreset, notificationsAllowed, notifPreset, notifyNow } from "@/src/notify";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda, useNotifPrefs } from "@/src/usePhone";

const hhmm = (m: number) => `${Math.floor(((m % 1440) + 1440) % 1440 / 60)}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;
const LEADS: { v: 0 | 60 | 120 | 180; label: string; sub: string }[] = [
  { v: 0, label: "Aucun rappel", sub: "Aucun rappel" },
  { v: 60, label: "1 heure avant", sub: "1 h avant" },
  { v: 120, label: "2 heures avant", sub: "2 h avant" },
  { v: 180, label: "3 heures avant", sub: "3 h avant" },
];
const PRESET_TEXT: Record<NotifPreset | "custom", string> = {
  calme: "Le minimum : les grèves et travaux de demain, la veille au soir. Rien la nuit.",
  normal: "Comme à l’installation : rappels de l’agenda, anniversaires, grèves et travaux de demain.",
  tout: "Tout ce que l’appli sait dire, même le week-end et le soir.",
  custom: "Sur mesure : vos propres choix, ci-dessous.",
};

// Une option : son interrupteur, et dessous la phrase qui dit ce qui arrivera
function Option({ icon, tint, label, phrase, value, onChange, testID }: { icon: string; tint: string; label: string; phrase: string; value: boolean; onChange: (v: boolean) => void; testID: string }) {
  // le nom passe à la ligne s'il le faut (traductions longues), jamais coupé par l'interrupteur
  return <SwitchRow testID={testID} icon={icon} tint={tint} label={label} sub={phrase} value={value} onChange={onChange} />;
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
  useEffect(() => {
    notificationsAllowed().then(setAllowed);
  }, []);
  const turnOn = async () => setAllowed(await askNotifications());

  const p: NotifPrefs = { ...DEFAULT_NOTIF, ...(prefs ?? {}) };
  const preset = prefs ? notifPreset(prefs) : "normal";
  const [a, b] = morningWindow(m.device ?? null);
  const lead = p.agenda_lead ?? 60;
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

  return (
    <SubPage title="Alertes" testID="settings-notifications" lead="Ce que le téléphone vous signale : l’heure de partir, le trafic de vos lignes, l’agenda.">
      {!allowed ? (
        <Group footer="Les notifications de OptiGo sont coupées sur ce téléphone.">
          <Row
            testID="notif-allow"
            icon="bell-off"
            tint={TINT.red}
            label="Autoriser les notifications"
            onPress={async () => {
              await turnOn();
              if (!(await notificationsAllowed())) Linking.openSettings();
            }}
          />
        </Group>
      ) : null}

      {/* trois préréglages : un toucher règle tout ; un réglage changé à la main donne « Sur mesure » */}
      <View style={[s.presets, { backgroundColor: scheme === "dark" ? "rgba(118,118,128,0.24)" : "rgba(118,118,128,0.12)" }]} testID="notif-presets">
        {(Object.keys(NOTIF_PRESETS) as NotifPreset[]).map((k) => {
          const on = preset === k;
          return (
            <Pressable
              key={k}
              testID={`notif-preset-${k}`}
              onPress={() => applyPreset(k)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.preset, on && { backgroundColor: scheme === "dark" ? "#636366" : "#FFFFFF" }]}
            >
              <Text style={[s.presetText, { color: colors.onSurface }, on && { fontFamily: fonts.semibold }]}>{NOTIF_PRESET_LABEL[k]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.presetNote} testID="notif-preset-text">
        {PRESET_TEXT[preset ?? "custom"]}
      </Text>

      <Group title="Avant de partir" footer="« Partez maintenant » : touchez « Me prévenir » sur l’accueil ou dans un itinéraire, le téléphone sonne à l’heure de partir.">
        {linked ? (
          <View>
            <MenuRow
              testID="notif-agenda-lead"
              icon="calendar-days"
              tint={TINT.pink}
              label="Rappels de l’agenda"
              value={lead}
              valueLabel={LEADS.find((l) => l.v === lead)?.sub ?? ""}
              options={LEADS.map((l) => ({ value: l.v, label: l.label }))}
              onChange={(v) => change({ agenda_lead: v as 0 | 60 | 120 | 180 }, v > 0)}
            />
            <Text style={s.phrase}>{lead ? t(`Une notification ${LEADS.find((l) => l.v === lead)?.sub ?? ""} chaque rendez-vous, avec l’heure et le lieu.`) : t("Aucun rappel avant vos rendez-vous.")}</Text>
          </View>
        ) : (
          <ElsewhereRow testID="elsewhere-agenda-link" icon="calendar-days" tint={TINT.pink} label="Rappels de l’agenda" value="Non relié" side="ecran" place="Agenda" to="/reglages/agenda" />
        )}
        {linked && lead ? (
          <Option
            icon="sun-medium"
            tint={TINT.orange}
            label="Journées entières"
            phrase="Un rappel à 8 h le jour même, pour ce qui dure toute la journée."
            value={!!p.agenda_all_day}
            onChange={(x) => change({ agenda_all_day: x }, x)}
            testID="notif-agenda-all-day"
          />
        ) : null}
      </Group>

      <Group title="Pendant le trajet">
        <Option
          icon="moon-star"
          tint={TINT.indigo}
          label="Dernier métro"
          phrase="Le soir, si vous n’êtes pas chez vous, un rappel 30 min avant le dernier métro."
          value={!!p.last_metro}
          onChange={(x) => change({ last_metro: x }, x)}
          testID="notif-last-metro"
        />
        <ElsewhereRow testID="elsewhere-live-trip" icon="navigation" tint={TINT.blue} label="Trajet en direct" side={null} place="Labo" to="/reglages/labo" />
      </Group>

      <Group title="Mes lignes">
        <Option
          icon="triangle-alert"
          tint={TINT.red}
          label="Alerte trafic du matin"
          phrase={t(`Si une de vos lignes est perturbée entre ${hhmm(a)} et ${hhmm(b)}, vous êtes prévenu. Android choisit le moment exact.`)}
          value={!!p.traffic}
          onChange={(x) => change({ traffic: x }, x)}
          testID="notif-traffic"
        />
        {p.traffic ? (
          <Option
            icon="calendar-range"
            tint={TINT.purple}
            label="Aussi le week-end"
            phrase="Le samedi et le dimanche matin aussi."
            value={!!p.traffic_weekend}
            onChange={(x) => change({ traffic_weekend: x })}
            testID="notif-traffic-weekend"
          />
        ) : null}
        <Option
          icon="calendar-x"
          tint={TINT.orange}
          label="Grèves et travaux"
          phrase="La veille vers 19 h, ceux de demain sur vos lignes (le vendredi : tout le week-end)."
          value={p.traffic_eve !== false}
          onChange={(x) => change({ traffic_eve: x }, x)}
          testID="notif-traffic-eve"
        />
      </Group>

      <Group title="Réveil et objet">
        <Option
          icon="cake"
          tint={TINT.purple}
          label="Anniversaires"
          phrase="À 9 h, le matin d’un anniversaire enregistré sur l’objet."
          value={p.birthdays !== false}
          onChange={(x) => change({ birthdays: x }, x)}
          testID="notif-birthdays"
        />
      </Group>

      <Group title="Silence">
        <Option
          icon="moon"
          tint={TINT.indigo}
          label="Heures de silence"
          phrase={
            p.quiet
              ? t(`Rien d’automatique ne sonne de ${from} à ${to} : une alerte attend la fin du silence. Ce que vous demandez vous-même passe toujours.`)
              : t("Les notifications peuvent arriver à toute heure.")
          }
          value={!!p.quiet}
          onChange={(x) => change({ quiet: x })}
          testID="notif-quiet"
        />
        {p.quiet ? <Row testID="notif-quiet-hours" icon="clock" tint={TINT.gray} label="De – à" value={`${from} – ${to}`} onPress={() => setQuietOpen(true)} /> : null}
      </Group>

      {/* l'action de la page : voir une vraie notification arriver */}
      <PressableScale
        testID="notif-test"
        scaleTo={0.98}
        style={[s.test, { backgroundColor: colors.brandHalo }]}
        onPress={async () => {
          await turnOn();
          await notifyNow(t("OptiGo · essai"), t("Voici à quoi ressemble une notification. Tout fonctionne sur ce téléphone."), "traffic", undefined, { always: true });
          setSent(true);
          setTimeout(() => setSent(false), 4000);
        }}
      >
        <Text style={[s.testText, { color: colors.brandPrimary }]}>{sent ? "Envoyée : regardez en haut de l’écran" : "Tester une notification"}</Text>
      </PressableScale>

      <QuietHoursSheet
        visible={quietOpen}
        start={from}
        end={to}
        title="Heures de silence"
        description="Pendant ces heures, rien d’automatique ne sonne. Une alerte attend la fin du silence."
        onClose={() => setQuietOpen(false)}
        onSave={(x, y) => {
          setQuietOpen(false);
          change({ quiet_from: x, quiet_to: y });
        }}
      />
      {followAvailable() ? (
        <Section title="Réveil du téléphone">
          <PhoneAlarmPart />
        </Section>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  presets: { marginTop: 18, borderRadius: 14, padding: 3, flexDirection: "row" },
  preset: { flex: 1, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  presetText: { fontFamily: fonts.medium, fontSize: 16 },
  presetNote: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  phrase: { paddingLeft: 57, paddingRight: 16, paddingBottom: 12, marginTop: -6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  test: { marginTop: 24, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  testText: { fontFamily: fonts.semibold, fontSize: 16 },
}));
